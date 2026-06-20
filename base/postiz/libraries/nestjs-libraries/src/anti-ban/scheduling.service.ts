// SPDX-License-Identifier: AGPL-3.0-or-later
// Somedia — Scheduling: persists anti-ban'd plans + dispatches due jobs.

import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import {
  HealthEventSeverity,
  HealthEventType,
  Integration,
  ScheduledJobStatus,
} from '@prisma/client';
import { PrismaRepository } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { IntegrationManager } from '@gitroom/nestjs-libraries/integrations/integration.manager';
import { IntegrationService } from '@gitroom/nestjs-libraries/database/prisma/integrations/integration.service';
import { AntiBanService, PlanInput } from '@gitroom/nestjs-libraries/anti-ban/anti-ban.service';
import { RateGovernor } from '@gitroom/nestjs-libraries/anti-ban/rate-governor';
import { AccountHealthMonitor } from '@gitroom/nestjs-libraries/anti-ban/health-monitor';
import { SchedulingRepository } from '@gitroom/nestjs-libraries/anti-ban/scheduling.repository';
import { XCostService } from '@gitroom/nestjs-libraries/x-cost/x-cost';

@Injectable()
export class SchedulingService {
  private readonly _log = new Logger('SchedulingService');

  constructor(
    private readonly _antiBan: AntiBanService,
    private readonly _repo: SchedulingRepository,
    private readonly _integrationManager: IntegrationManager,
    private readonly _integrationService: IntegrationService,
    private readonly _integrationsModel: PrismaRepository<'integration'>,
    private readonly _rate: RateGovernor,
    private readonly _health: AccountHealthMonitor,
    private readonly _xCost: XCostService
  ) {}

  /** Run the anti-ban pipeline + persist ScheduledJob rows. */
  async schedule(input: PlanInput) {
    const plan = await this._antiBan.planFanOut(input);
    if (!plan.ok) {
      return { ok: false, blockingIssues: plan.blockingIssues, warnings: plan.warnings, jobs: [] };
    }
    if (plan.jobs.length === 0) {
      return { ok: true, blockingIssues: [], warnings: plan.warnings, jobs: [] };
    }

    const rows = plan.jobs.map((j) => ({
      organizationId: input.organizationId,
      draftId: input.draftId ?? null,
      integrationId: j.integrationId,
      caption: j.caption,
      mediaUrls: j.mediaUrls,
      hook: j.hook ?? null,
      scheduledAt: j.scheduledAt,
      jitterOffsetMs: j.jitterOffsetMs,
      status: j.holdReason ? ScheduledJobStatus.HELD : ScheduledJobStatus.PENDING,
      holdReason: j.holdReason ?? null,
    }));

    await this._repo.createMany(rows);
    return { ok: true, blockingIssues: [], warnings: plan.warnings, jobs: rows };
  }

  list(orgId: string, opts: { from?: Date; to?: Date; limit?: number } = {}) {
    return this._repo.list(orgId, opts);
  }

  cancel(id: string, orgId: string) {
    return this._repo.markCancelled(id, orgId);
  }

  /** Called by the worker tick. Picks claimed jobs and publishes each.
   * Returns counts: dispatched (claimed), published (truly succeeded), retried (rescheduled), failed (terminal). */
  async dispatchDueJobs(now = new Date()) {
    const claimed = await this._repo.claimDueJobs(now, 25);
    if (!claimed.length) return { dispatched: 0, published: 0, retried: 0, failed: 0 };

    let published = 0;
    let retried = 0;
    let failed = 0;

    for (const job of claimed) {
      try {
        const outcome = await this._publishOne(job);
        if (outcome === 'published') published++;
        else if (outcome === 'retried') retried++;
        else failed++;
      } catch (e: any) {
        failed++;
        this._log.error(`Job ${job.id} crashed: ${e?.message ?? e}`);
      }
    }
    return { dispatched: claimed.length, published, retried, failed };
  }

  // ---- private --------------------------------------------------------------

  private async _publishOne(job: {
    id: string;
    integrationId: string;
    caption: string;
    mediaUrls: string[];
    organizationId: string;
    attempts: number;
  }): Promise<'published' | 'retried' | 'failed'> {
    const integration = await this._integrationsModel.model.integration.findUnique({
      where: { id: job.integrationId },
    });
    if (!integration) {
      await this._repo.markFailed(job.id, 'Integration no longer exists', false);
      return 'failed';
    }
    if (integration.disabled || integration.refreshNeeded) {
      await this._repo.markFailed(
        job.id,
        integration.refreshNeeded ? 'Integration needs reconnect (token issue)' : 'Integration disabled',
        false
      );
      return 'failed';
    }

    const provider = this._integrationManager.getSocialIntegration(integration.providerIdentifier);
    if (!provider || (provider as any).missing) {
      await this._repo.markFailed(job.id, `No provider for ${integration.providerIdentifier}`, false);
      return 'failed';
    }

    const accessToken = await this._safeDecrypt(integration.token);

    const postDetails = [
      {
        id: job.id,
        message: job.caption,
        settings: {},
        media: (job.mediaUrls ?? []).map((url) => ({ url, path: url, alt: '' })) as any,
      },
    ];

    try {
      const responses = await (provider as any).post(
        job.id,
        accessToken,
        postDetails,
        integration as Integration
      );
      const externalPostId = responses?.[0]?.postId ?? null;
      await this._repo.markPublished(job.id, externalPostId);
      await this._rate.recordPublish(integration.id, new Date());
      await this._health.recordHealthy(integration.id, 'publish ok');
      // X-only: log per-post cost for budget tracking.
      if (/^x$|^twitter$/i.test(integration.providerIdentifier)) {
        try {
          await this._xCost.recordXPublish({
            organizationId: integration.organizationId,
            integrationId: integration.id,
            scheduledJobId: job.id,
            caption: job.caption,
            externalPostId: externalPostId ?? undefined,
          });
        } catch (e: any) {
          this._log.warn(`X cost log failed for ${job.id}: ${e?.message}`);
        }
      }
      return 'published';
    } catch (err: any) {
      const status = err?.response?.status ?? err?.status;
      const message = err?.response?.data?.error?.message ?? err?.message ?? String(err);
      if (status === 429) {
        await this._health.record({
          integrationId: integration.id,
          type: HealthEventType.RATE_LIMIT_HIT,
          severity: HealthEventSeverity.WARN,
          detail: message,
        });
        return (await this._rescheduleOrFail(job, message, 30)) ? 'retried' : 'failed';
      } else if (status === 401 || /token|auth/i.test(message)) {
        await this._health.record({
          integrationId: integration.id,
          type: HealthEventType.AUTH_FAIL,
          severity: HealthEventSeverity.CRITICAL,
          detail: message,
        });
        await this._repo.markFailed(job.id, `Auth failure: ${message}`, false);
        return 'failed';
      } else {
        await this._health.record({
          integrationId: integration.id,
          type: HealthEventType.PUBLISH_FAIL,
          severity: HealthEventSeverity.WARN,
          detail: message,
        });
        return (await this._rescheduleOrFail(job, message, 5)) ? 'retried' : 'failed';
      }
    }
  }

  /** Returns true if rescheduled, false if marked terminally failed. */
  private async _rescheduleOrFail(
    job: { id: string; attempts: number },
    message: string,
    minutesAhead: number
  ): Promise<boolean> {
    const MAX_ATTEMPTS = 3;
    if (job.attempts >= MAX_ATTEMPTS) {
      await this._repo.markFailed(job.id, `${message} (${job.attempts} attempts)`, false);
      return false;
    }
    const next = new Date(Date.now() + minutesAhead * 60 * 1000);
    await this._repo.reschedule(job.id, next, `Retry ${job.attempts}/${MAX_ATTEMPTS}: ${message.slice(0, 200)}`);
    return true;
  }

  private async _safeDecrypt(maybeEncrypted: string | null): Promise<string> {
    if (!maybeEncrypted) return '';
    // IntegrationService's repository uses Postiz's AuthService for decrypt.
    // Try via integration service helper; if not available, return raw.
    const fn = (this._integrationService as any).decryptToken;
    if (typeof fn === 'function') return fn.call(this._integrationService, maybeEncrypted);
    return maybeEncrypted;
  }
}
