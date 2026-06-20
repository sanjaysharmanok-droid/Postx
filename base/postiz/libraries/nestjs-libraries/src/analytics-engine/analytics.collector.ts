// SPDX-License-Identifier: AGPL-3.0-or-later
// Somedia — Insights collector. Runs on a Nest cron every 6 hours.
// For each ScheduledJob with status=PUBLISHED + externalPostId set, calls
// the social provider's `postAnalytics()` (Postiz interface) and appends a
// snapshot to PostAnalytics.

import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { ScheduledJobStatus } from '@prisma/client';
import { PrismaRepository } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { IntegrationManager } from '@gitroom/nestjs-libraries/integrations/integration.manager';

/** Loose shape of what Postiz providers return from postAnalytics(). */
interface ProviderAnalyticsItem {
  label?: string;
  value?: number | string;
  // Some providers return arrays of points; we treat the LAST (most recent) value.
  data?: { value: number; label?: string; total?: number }[];
}

@Injectable()
export class AnalyticsCollector {
  private readonly _log = new Logger('AnalyticsCollector');
  private _running = false;

  constructor(
    private readonly _scheduled: PrismaRepository<'scheduledJob'>,
    private readonly _integrations: PrismaRepository<'integration'>,
    private readonly _analytics: PrismaRepository<'postAnalytics'>,
    private readonly _integrationManager: IntegrationManager
  ) {}

  /** Every 6 hours. Spec D7 says 6-12h. */
  @Cron('0 */6 * * *')
  async tick() {
    if (this._running) return;
    this._running = true;
    try {
      const result = await this.collectOnce();
      if (result.attempted > 0) {
        this._log.log(
          `Tick: posts=${result.attempted} ok=${result.ok} skipped=${result.skipped} failed=${result.failed}`
        );
      }
    } catch (e: any) {
      this._log.error(`Tick failed: ${e?.message ?? e}`);
    } finally {
      this._running = false;
    }
  }

  /** Manual trigger — exposed via controller. Iterates published jobs from the last 60d. */
  async collectOnce() {
    const since = new Date(Date.now() - 60 * 24 * 60 * 60 * 1000);
    const jobs = await this._scheduled.model.scheduledJob.findMany({
      where: {
        status: ScheduledJobStatus.PUBLISHED,
        externalPostId: { not: null },
        publishedAt: { gte: since },
      },
      orderBy: { publishedAt: 'desc' },
      take: 500,
    });

    let ok = 0;
    let skipped = 0;
    let failed = 0;
    for (const job of jobs) {
      try {
        const integ = await this._integrations.model.integration.findUnique({
          where: { id: job.integrationId },
        });
        if (!integ || integ.deletedAt || integ.disabled || integ.refreshNeeded) {
          skipped++;
          continue;
        }
        const provider = this._integrationManager.getSocialIntegration(integ.providerIdentifier);
        if (!provider || (provider as any).postAnalytics == null) {
          skipped++;
          continue;
        }
        const raw = await (provider as any).postAnalytics(integ, job.externalPostId);
        const metrics = this._normalise(raw);
        await this._analytics.model.postAnalytics.create({
          data: {
            organizationId: job.organizationId,
            integrationId: job.integrationId,
            scheduledJobId: job.id,
            externalPostId: job.externalPostId!,
            hook: job.hook,
            ...metrics,
            rawJson: raw as any,
          },
        });
        ok++;
      } catch (e: any) {
        failed++;
        this._log.warn(`Post ${job.id} analytics fail: ${e?.message ?? e}`);
      }
    }
    return { attempted: jobs.length, ok, skipped, failed };
  }

  /**
   * Normalise the heterogeneous shapes Postiz providers return.
   * Each provider returns an array of metric items with label + value (or data[]).
   * We match common labels case-insensitively.
   */
  private _normalise(raw: any) {
    const out: {
      reach?: number;
      impressions?: number;
      likes?: number;
      comments?: number;
      shares?: number;
      saves?: number;
      videoViews?: number;
      accountFollowers?: number;
    } = {};
    if (!Array.isArray(raw)) return out;
    for (const item of raw as ProviderAnalyticsItem[]) {
      const label = (item?.label ?? '').toLowerCase();
      const value =
        typeof item?.value === 'number'
          ? item.value
          : typeof item?.value === 'string'
            ? Number(item.value)
            : Array.isArray(item?.data) && item.data.length
              ? Number(item.data[item.data.length - 1]?.value ?? 0)
              : undefined;
      if (value == null || !Number.isFinite(value)) continue;
      if (/reach/.test(label)) out.reach = value;
      else if (/impressions|views(?!.*video)/.test(label)) out.impressions = value;
      else if (/^likes?$/.test(label) || /favourites?/.test(label)) out.likes = value;
      else if (/comment|repl(y|ies)/.test(label)) out.comments = value;
      else if (/share|repost|retweet/.test(label)) out.shares = value;
      else if (/save|bookmark/.test(label)) out.saves = value;
      else if (/video.?view/.test(label)) out.videoViews = value;
      else if (/follower/.test(label)) out.accountFollowers = value;
    }
    return out;
  }
}
