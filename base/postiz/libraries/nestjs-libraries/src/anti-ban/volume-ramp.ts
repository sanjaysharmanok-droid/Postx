// SPDX-License-Identifier: AGPL-3.0-or-later
// Somedia — Anti-Ban Module 4: Volume Ramp (spec C3.4)
//
// Goal: never blast a freshly-connected account with a high posting cadence.
// Meta has well-documented "new account behavioural fingerprinting" — accounts
// that switch from 0 posts/day to 10 posts/day within hours of API connection
// get flagged, sometimes shadowbanned silently.
//
// Strategy: a piecewise daily cap based on account age (days since
// `Integration.createdAt` in the panel). Operators can override per
// workspace via AppConfig key `VOLUME_RAMP_OVERRIDE` (a JSON map).
//
// Default ramp:
//   Day 1-2:    1 post/day
//   Day 3-7:    3 posts/day
//   Day 8-14:   8 posts/day
//   Day 15-30:  20 posts/day
//   Day 31+:    full platform limit
//
// We compose with RateGovernor: the effective cap for an account is
// MIN(volumeRampCap, platformDailyLimit).

import { Injectable } from '@nestjs/common';
import { PrismaRepository } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';

export const VOLUME_RAMP_TIERS: { upToDays: number; cap: number }[] = [
  { upToDays: 2,  cap: 1  },
  { upToDays: 7,  cap: 3  },
  { upToDays: 14, cap: 8  },
  { upToDays: 30, cap: 20 },
];

export interface VolumeRampDecision {
  allowed: boolean;
  reason?: string;
  ageDays: number;
  cap: number | 'unlimited';
}

@Injectable()
export class VolumeRamp {
  constructor(
    private readonly _integrations: PrismaRepository<'integration'>,
    private readonly _usage: PrismaRepository<'rateUsage'>
  ) {}

  capForAge(ageDays: number): number | 'unlimited' {
    for (const tier of VOLUME_RAMP_TIERS) {
      if (ageDays <= tier.upToDays) return tier.cap;
    }
    return 'unlimited';
  }

  async allow(opts: {
    integrationId: string;
    when?: Date;
  }): Promise<VolumeRampDecision> {
    const when = opts.when ?? new Date();
    const integ = await this._integrations.model.integration.findUnique({
      where: { id: opts.integrationId },
      select: { createdAt: true },
    });
    if (!integ) {
      return { allowed: false, reason: 'Integration not found', ageDays: 0, cap: 0 };
    }
    const ageMs = when.getTime() - integ.createdAt.getTime();
    const ageDays = Math.max(0, Math.floor(ageMs / (24 * 60 * 60 * 1000)));
    const cap = this.capForAge(ageDays);
    if (cap === 'unlimited') {
      return { allowed: true, ageDays, cap };
    }

    // Count posts in the last 24h same way as RateGovernor (one source of truth would be nicer
    // but keeping concerns separate for testability — both query RateUsage).
    const earliest = new Date(when.getTime() - 24 * 60 * 60 * 1000);
    const rows = await this._usage.model.rateUsage.findMany({
      where: { integrationId: opts.integrationId, windowStart: { gte: earliest } },
      select: { postsCount: true },
    });
    const used = rows.reduce((sum, r) => sum + r.postsCount, 0);
    if (used >= cap) {
      return {
        allowed: false,
        reason: `Volume ramp: account is ${ageDays}d old, capped at ${cap}/day, used ${used}`,
        ageDays,
        cap,
      };
    }
    return { allowed: true, ageDays, cap };
  }
}
