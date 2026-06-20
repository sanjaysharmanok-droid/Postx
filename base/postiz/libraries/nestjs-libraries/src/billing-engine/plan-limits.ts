// SPDX-License-Identifier: AGPL-3.0-or-later
// Somedia — Plan tier defaults. The actual SomediaPlan rows can override per
// workspace (Enterprise tier especially), but new workspaces get these
// numbers when their plan is first created.

import { SomediaPlanTier } from '@prisma/client';

export interface PlanTierDefaults {
  maxConnectedAccounts: number;
  maxPostsPerDay: number;
  maxAiCostUsdPerMonth: number;
  maxXSpendUsdPerMonth: number;
  monthlyPriceUsd: number;
  monthlyPriceInr: number;
}

export const PLAN_TIER_DEFAULTS: Record<SomediaPlanTier, PlanTierDefaults> = {
  TRIAL: {
    maxConnectedAccounts: 2,
    maxPostsPerDay: 10,
    maxAiCostUsdPerMonth: 1.0,
    maxXSpendUsdPerMonth: 0.0,
    monthlyPriceUsd: 0,
    monthlyPriceInr: 0,
  },
  STARTER: {
    maxConnectedAccounts: 5,
    maxPostsPerDay: 50,
    maxAiCostUsdPerMonth: 10.0,
    maxXSpendUsdPerMonth: 0.0,
    monthlyPriceUsd: 19,
    monthlyPriceInr: 1599,
  },
  GROWTH: {
    maxConnectedAccounts: 20,
    maxPostsPerDay: 200,
    maxAiCostUsdPerMonth: 40.0,
    maxXSpendUsdPerMonth: 50.0,
    monthlyPriceUsd: 49,
    monthlyPriceInr: 3999,
  },
  AGENCY: {
    maxConnectedAccounts: 100,
    maxPostsPerDay: 1000,
    maxAiCostUsdPerMonth: 200.0,
    maxXSpendUsdPerMonth: 200.0,
    monthlyPriceUsd: 149,
    monthlyPriceInr: 11999,
  },
  ENTERPRISE: {
    // Defaults — Enterprise SHOULD be set per-workspace by the operator.
    maxConnectedAccounts: 1000,
    maxPostsPerDay: 10000,
    maxAiCostUsdPerMonth: 2000,
    maxXSpendUsdPerMonth: 2000,
    monthlyPriceUsd: 0,           // negotiated
    monthlyPriceInr: 0,
  },
};
