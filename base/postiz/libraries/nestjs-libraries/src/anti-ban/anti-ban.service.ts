// SPDX-License-Identifier: AGPL-3.0-or-later
// Somedia — Anti-Ban orchestrator.
//
// Per spec C3 pipeline order:
//   1. Spin                      (per-account caption variation)
//   5. Content-rights check       (block obvious DMCA-shape posts)
//   3. Rate governor              (under platform daily cap?)
//   4. Volume ramp                (under age-based safety cap?)
//   2. Timing jitter              (assign distinct slot to each account)
//   → enqueue per-account job
//   6. Health monitor             (post-publish, in worker)
//
// This file provides `planFanOut(input)` which produces ScheduledJob plans
// for a list of accounts. The caller persists them and enqueues BullMQ jobs.

import { Injectable, Logger } from '@nestjs/common';
import { ContentSpinner } from '@gitroom/nestjs-libraries/anti-ban/content-spinner';
import { checkContentRights } from '@gitroom/nestjs-libraries/anti-ban/content-rights';
import { jitterAccounts } from '@gitroom/nestjs-libraries/anti-ban/jitter';
import { RateGovernor } from '@gitroom/nestjs-libraries/anti-ban/rate-governor';
import { VolumeRamp } from '@gitroom/nestjs-libraries/anti-ban/volume-ramp';
import { AccountHealthMonitor } from '@gitroom/nestjs-libraries/anti-ban/health-monitor';
import { XCostService } from '@gitroom/nestjs-libraries/x-cost/x-cost';

export interface PlanInput {
  organizationId: string;
  baseCaption: string;
  mediaUrls: string[];
  baseTime: Date;                     // operator's intended slot
  /** Each entry describes one connected account to fan out to. */
  targets: {
    integrationId: string;
    platform: string;
    accountLabel: string;
    audienceHint?: string;
  }[];
  /** Optional content-rights metadata. */
  sourceUrls?: string[];
  mediaLicense?: string;
  /** When draft-driven, link the resulting jobs back to the AiDraft. */
  draftId?: string;
  /** Hook to thread through to the worker (audit/UX only). */
  hook?: string;
}

export interface PlannedJob {
  integrationId: string;
  platform: string;
  caption: string;
  mediaUrls: string[];
  scheduledAt: Date;
  jitterOffsetMs: number;
  hook?: string;
  /** When set, the job is held instead of running. Worker won't try to publish. */
  holdReason?: string;
}

export interface PlanOutput {
  ok: boolean;
  /** Pre-flight content-rights issues that block the entire plan. */
  blockingIssues: string[];
  /** Non-blocking warnings. */
  warnings: string[];
  jobs: PlannedJob[];
}

@Injectable()
export class AntiBanService {
  private readonly _log = new Logger('AntiBanService');

  constructor(
    private readonly _spinner: ContentSpinner,
    private readonly _rate: RateGovernor,
    private readonly _ramp: VolumeRamp,
    private readonly _health: AccountHealthMonitor,
    private readonly _xCost: XCostService
  ) {}

  async planFanOut(input: PlanInput): Promise<PlanOutput> {
    // Step 5 (early): content-rights pre-flight. If the BASE caption fails,
    // block the whole plan — spinning won't fix copyright issues.
    const rights = checkContentRights({
      caption: input.baseCaption,
      mediaUrls: input.mediaUrls,
      sourceUrls: input.sourceUrls,
      mediaLicense: input.mediaLicense,
    });
    if (!rights.ok) {
      return { ok: false, blockingIssues: rights.issues, warnings: rights.warnings, jobs: [] };
    }

    // Step 2: assign distinct time slots up-front so we know each account's `when`
    // for the rate / ramp checks.
    const slots = jitterAccounts(
      input.baseTime,
      input.targets.map((t) => t.integrationId)
    );
    const slotById = new Map(slots.map((s) => [s.integrationId, s]));

    // Per-account: spin, then run gates (3, 4, 6).
    const jobs: PlannedJob[] = [];
    for (const t of input.targets) {
      const slot = slotById.get(t.integrationId)!;

      // Gate 6: account-health pre-flight (don't even spin if account is paused).
      const safe = await this._health.isSafe(t.integrationId);
      if (!safe) {
        jobs.push({
          ...this._emptyJob(t, input, slot),
          holdReason: 'health-paused',
        });
        continue;
      }

      // Gate 3: rate governor at the slot time.
      const rate = await this._rate.canPost({
        integrationId: t.integrationId,
        platform: t.platform,
        when: slot.scheduledAt,
      });
      if (!rate.allowed) {
        jobs.push({
          ...this._emptyJob(t, input, slot),
          holdReason: `rate-limit (${rate.used24h}/${rate.limit})`,
        });
        continue;
      }

      // Gate 4: volume ramp.
      const ramp = await this._ramp.allow({
        integrationId: t.integrationId,
        when: slot.scheduledAt,
      });
      if (!ramp.allowed) {
        jobs.push({
          ...this._emptyJob(t, input, slot),
          holdReason: `volume-ramp (${ramp.reason})`,
        });
        continue;
      }

      // Step 1: spin caption for this account.
      let caption: string;
      try {
        const spun = await this._spinner.spin({
          organizationId: input.organizationId,
          integrationId: t.integrationId,
          accountLabel: t.accountLabel,
          audienceHint: t.audienceHint,
          baseCaption: input.baseCaption,
          platform: t.platform,
        });
        caption = spun.caption;
      } catch (e: any) {
        this._log.warn(`Spin failed for ${t.integrationId}, using base caption: ${e?.message}`);
        caption = input.baseCaption;
      }

      // X-only gate: monthly budget cap (spec D5). Runs AFTER spin so we know
      // the exact caption being charged (link vs text → ~13× cost difference).
      if (/^x$|^twitter$/i.test(t.platform)) {
        const budget = await this._xCost.canSpendForCaption(input.organizationId, caption);
        if (!budget.allowed) {
          jobs.push({
            integrationId: t.integrationId,
            platform: t.platform,
            caption,
            mediaUrls: input.mediaUrls,
            scheduledAt: slot.scheduledAt,
            jitterOffsetMs: slot.offsetMs,
            hook: input.hook,
            holdReason: `x-budget (${budget.reason})`,
          });
          continue;
        }
      }

      jobs.push({
        integrationId: t.integrationId,
        platform: t.platform,
        caption,
        mediaUrls: input.mediaUrls,
        scheduledAt: slot.scheduledAt,
        jitterOffsetMs: slot.offsetMs,
        hook: input.hook,
      });
    }

    return { ok: true, blockingIssues: [], warnings: rights.warnings, jobs };
  }

  private _emptyJob(
    t: PlanInput['targets'][0],
    input: PlanInput,
    slot: { scheduledAt: Date; offsetMs: number }
  ): PlannedJob {
    return {
      integrationId: t.integrationId,
      platform: t.platform,
      caption: input.baseCaption, // store raw so operator can see what would have been spun
      mediaUrls: input.mediaUrls,
      scheduledAt: slot.scheduledAt,
      jitterOffsetMs: slot.offsetMs,
      hook: input.hook,
    };
  }
}
