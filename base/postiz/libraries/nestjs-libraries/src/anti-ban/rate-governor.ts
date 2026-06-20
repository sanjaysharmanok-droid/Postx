// SPDX-License-Identifier: AGPL-3.0-or-later
// Somedia — Anti-Ban Module 3: Rate Governor (spec C3.3)
//
// Goal: enforce per-account + per-platform API limits BEFORE we hit the
// platform's own throttle. Platform throttles cause:
//   - 429 responses (just slow)
//   - account flags (much worse)
// So we self-limit conservatively below the published ceilings.
//
// Limits (from spec E2 + Meta/X docs):
//   Instagram:  100 posts / 24h
//   Threads:    250 posts / 24h
//   X:          ~50 posts/3h soft, no hard daily limit (cost is the gov)
//
// Storage: RateUsage table, one row per (integration × hour). We answer
// "can this account post now?" by SUMming the last 24 hourly rows.

import { Injectable } from '@nestjs/common';
import { PrismaRepository } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';

export const PLATFORM_DAILY_POST_LIMITS: Record<string, number> = {
  instagram: 95,                  // platform: 100, we leave headroom
  'instagram-standalone': 95,
  threads: 240,                   // platform: 250
  x: 60,                          // hourly average: ~2.5/h, daily soft cap
  facebook: 90,
  linkedin: 100,                  // platform doesn't publish a hard number
  tiktok: 30,
  youtube: 10,
};

export interface RateGovernorDecision {
  allowed: boolean;
  reason?: string;
  used24h: number;
  limit: number;
}

function hourBucket(d: Date): Date {
  const x = new Date(d);
  x.setUTCMinutes(0, 0, 0);
  return x;
}

@Injectable()
export class RateGovernor {
  constructor(private readonly _usage: PrismaRepository<'rateUsage'>) {}

  /** Sum posts in the last 24 hourly buckets ending at `now`. */
  private async _used24h(integrationId: string, now: Date) {
    const earliest = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    const rows = await this._usage.model.rateUsage.findMany({
      where: { integrationId, windowStart: { gte: earliest } },
      select: { postsCount: true },
    });
    return rows.reduce((sum, r) => sum + r.postsCount, 0);
  }

  async canPost(opts: {
    integrationId: string;
    platform: string;
    /** When the post is scheduled; defaults to now. */
    when?: Date;
    /** Override default limit (e.g. tier-gated higher caps in Phase 8). */
    limitOverride?: number;
  }): Promise<RateGovernorDecision> {
    const when = opts.when ?? new Date();
    const limit =
      opts.limitOverride ??
      PLATFORM_DAILY_POST_LIMITS[opts.platform.toLowerCase()] ??
      100;
    const used = await this._used24h(opts.integrationId, when);
    if (used >= limit) {
      return {
        allowed: false,
        reason: `Account at ${used}/${limit} posts in last 24h`,
        used24h: used,
        limit,
      };
    }
    return { allowed: true, used24h: used, limit };
  }

  /** Increment the post count after a successful publish. */
  async recordPublish(integrationId: string, at = new Date()) {
    const win = hourBucket(at);
    await this._usage.model.rateUsage.upsert({
      where: { integrationId_windowStart: { integrationId, windowStart: win } },
      create: { integrationId, windowStart: win, postsCount: 1, dmsCount: 0 },
      update: { postsCount: { increment: 1 } },
    });
  }

  /** Increment DM count (used by future DM features; tracked here for symmetry). */
  async recordDm(integrationId: string, at = new Date()) {
    const win = hourBucket(at);
    await this._usage.model.rateUsage.upsert({
      where: { integrationId_windowStart: { integrationId, windowStart: win } },
      create: { integrationId, windowStart: win, postsCount: 0, dmsCount: 1 },
      update: { dmsCount: { increment: 1 } },
    });
  }
}
