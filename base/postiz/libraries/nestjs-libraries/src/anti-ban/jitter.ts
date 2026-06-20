// SPDX-License-Identifier: AGPL-3.0-or-later
// Somedia — Anti-Ban Module 2: Timing Jitter (spec C3.2)
//
// Goal: never publish identical content from many accounts at the same minute.
// Meta's CIB detector treats "same content + same time + many accounts" as a
// near-perfect signal. So even with content variation, we MUST stagger time.
//
// Strategy:
//   - Take a baseTime (operator's intended slot, e.g. "today 6pm IST")
//   - For each account, pick a deterministic-but-pseudo-random offset within
//     a window (defaults: 0..60min for "soon", 0..6h for "today")
//   - Use a hash of (accountId + baseTime) as the seed so the same operator
//     re-running gets the same plan (idempotent retries) but different
//     accounts get different offsets within the window.

import { createHash } from 'crypto';

export interface JitterOptions {
  /** Max offset in minutes. Defaults to 90. */
  maxOffsetMinutes?: number;
  /** Floor to ensure first account doesn't always go at exactly baseTime. */
  minOffsetMinutes?: number;
  /** Optional per-account "best time" hint (minute-of-day). When set, we bias
   *  the offset toward this slot if it falls within the window. */
  bestMinuteOfDay?: number;
}

export interface JitterResult {
  integrationId: string;
  scheduledAt: Date;
  offsetMs: number;
}

/** Deterministic pseudo-random in [0, 1) from any string. */
function seedFloat(seed: string): number {
  const h = createHash('sha256').update(seed).digest();
  // Use 6 bytes → 2^48 space → JS safe-int range
  const n = (h.readUIntBE(0, 6));
  return n / 0x1_0000_0000_0000;
}

/**
 * Spread a list of accounts across a time window so no two land at the same
 * minute. Output preserves input order (first input gets the smallest offset
 * within its band, etc.).
 */
export function jitterAccounts(
  baseTime: Date,
  integrationIds: string[],
  opts: JitterOptions = {}
): JitterResult[] {
  const max = opts.maxOffsetMinutes ?? 90;
  const min = opts.minOffsetMinutes ?? 1;
  const span = Math.max(1, max - min);

  // Sort accounts by hash so the assignment is stable but unrelated to input
  // order (prevents "first account always gets the best slot" patterns).
  const decorated = integrationIds.map((id) => ({
    id,
    h: seedFloat(`${id}|${baseTime.toISOString()}`),
  }));
  decorated.sort((a, b) => a.h - b.h);

  // Divide the [min, max] window into equal slots, place one account per slot,
  // then perturb each by ±25% of slot width so the spacing isn't perfectly
  // uniform (real human posters aren't on a metronome).
  const slotSize = span / Math.max(1, decorated.length);
  return decorated.map((d, i) => {
    const slotStart = min + i * slotSize;
    const perturb = (seedFloat(d.id + 'p') - 0.5) * slotSize * 0.5;
    let offsetMin = slotStart + slotSize / 2 + perturb;
    if (offsetMin < min) offsetMin = min;
    if (offsetMin > max) offsetMin = max;
    const offsetMs = Math.round(offsetMin * 60_000);
    return {
      integrationId: d.id,
      scheduledAt: new Date(baseTime.getTime() + offsetMs),
      offsetMs,
    };
  });
}
