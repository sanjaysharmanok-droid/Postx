// SPDX-License-Identifier: AGPL-3.0-or-later
// Somedia — X (Twitter) cost classifier + tracker.
// Spec D5: detect link posts, surface estimated cost, enforce per-workspace
// monthly budget cap from app_config.

import { Injectable } from '@nestjs/common';
import { PrismaRepository } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { AppConfigService } from '@gitroom/nestjs-libraries/app-config/app-config.service';
import { AppConfigScope, XPostType } from '@prisma/client';

// 2026 X v2 pay-per-use pricing (micro-USD = USD * 1e6).
// Source: spec A3 + getlate/X dev portal pricing references.
export const X_COST_MICRO_USD: Record<XPostType, number> = {
  TEXT: 15_000,    // $0.015
  LINK: 200_000,   // $0.20
  READ: 5_000,     // $0.005
};

const URL_RE = /https?:\/\/\S+/i;

export function classifyXPost(caption: string): XPostType {
  return URL_RE.test(caption) ? XPostType.LINK : XPostType.TEXT;
}

export function estimateXCostMicroUsd(caption: string): number {
  return X_COST_MICRO_USD[classifyXPost(caption)];
}

export function monthBucket(date: Date = new Date()): string {
  const y = date.getUTCFullYear();
  const m = `${date.getUTCMonth() + 1}`.padStart(2, '0');
  return `${y}-${m}`;
}

export interface BudgetDecision {
  /** True = within budget (or no cap configured). */
  allowed: boolean;
  monthBucket: string;
  spentMicroUsd: number;
  capMicroUsd: number | null;     // null = no cap
  estimatedCostMicroUsd: number;  // cost of THIS prospective post
  reason?: string;
}

@Injectable()
export class XCostService {
  constructor(
    private readonly _costs: PrismaRepository<'xPostCost'>,
    private readonly _config: AppConfigService
  ) {}

  /** Sum X spend for a workspace in a given month (YYYY-MM). Defaults to current month. */
  async monthSpendMicroUsd(organizationId: string, bucket = monthBucket()): Promise<number> {
    const agg = await this._costs.model.xPostCost.aggregate({
      where: { organizationId, monthBucket: bucket },
      _sum: { costMicroUsd: true },
    });
    return agg._sum.costMicroUsd ?? 0;
  }

  /** Per-org cap from app_config, falling back to GLOBAL. Returns null if unset (no cap). */
  async getMonthlyCapMicroUsd(organizationId: string): Promise<number | null> {
    // Stored as USD string (e.g. "50.00"). We parse to micro-USD.
    const raw = await this._config.tryGetConfig('X_MONTHLY_BUDGET_USD', {
      scope: AppConfigScope.ORGANIZATION,
      organizationId,
    });
    if (!raw) return null;
    const usd = Number(raw);
    if (!Number.isFinite(usd) || usd <= 0) return null;
    return Math.round(usd * 1_000_000);
  }

  /** Run before scheduling an X job. Returns whether this post fits under the monthly cap. */
  async canSpendForCaption(
    organizationId: string,
    caption: string
  ): Promise<BudgetDecision> {
    const bucket = monthBucket();
    const estimated = estimateXCostMicroUsd(caption);
    const [spent, cap] = await Promise.all([
      this.monthSpendMicroUsd(organizationId, bucket),
      this.getMonthlyCapMicroUsd(organizationId),
    ]);
    if (cap == null) {
      return { allowed: true, monthBucket: bucket, spentMicroUsd: spent, capMicroUsd: null, estimatedCostMicroUsd: estimated };
    }
    const fits = spent + estimated <= cap;
    return {
      allowed: fits,
      monthBucket: bucket,
      spentMicroUsd: spent,
      capMicroUsd: cap,
      estimatedCostMicroUsd: estimated,
      reason: fits
        ? undefined
        : `Monthly X budget would be exceeded ($${(spent / 1_000_000).toFixed(2)} spent + $${(estimated / 1_000_000).toFixed(2)} this post > $${(cap / 1_000_000).toFixed(2)} cap)`,
    };
  }

  /** Called by the worker after a successful X publish. */
  async recordXPublish(input: {
    organizationId: string;
    integrationId: string;
    scheduledJobId?: string;
    caption: string;
    externalPostId?: string;
    at?: Date;
  }) {
    const at = input.at ?? new Date();
    const type = classifyXPost(input.caption);
    return this._costs.model.xPostCost.create({
      data: {
        organizationId: input.organizationId,
        integrationId: input.integrationId,
        scheduledJobId: input.scheduledJobId ?? null,
        type,
        costMicroUsd: X_COST_MICRO_USD[type],
        externalPostId: input.externalPostId ?? null,
        monthBucket: monthBucket(at),
        createdAt: at,
      },
    });
  }

  /** Recent breakdown for the spend-view UI. */
  async monthBreakdown(organizationId: string, bucket = monthBucket()) {
    const grouped = await this._costs.model.xPostCost.groupBy({
      by: ['type'],
      where: { organizationId, monthBucket: bucket },
      _count: { _all: true },
      _sum: { costMicroUsd: true },
    });
    const cap = await this.getMonthlyCapMicroUsd(organizationId);
    const totalSpent = grouped.reduce((a, g) => a + (g._sum.costMicroUsd ?? 0), 0);
    return {
      monthBucket: bucket,
      capMicroUsd: cap,
      capUsd: cap == null ? null : cap / 1_000_000,
      spentMicroUsd: totalSpent,
      spentUsd: totalSpent / 1_000_000,
      remainingMicroUsd: cap == null ? null : cap - totalSpent,
      remainingUsd: cap == null ? null : (cap - totalSpent) / 1_000_000,
      byType: grouped.map((g) => ({
        type: g.type,
        count: g._count._all,
        costMicroUsd: g._sum.costMicroUsd ?? 0,
        costUsd: (g._sum.costMicroUsd ?? 0) / 1_000_000,
      })),
    };
  }
}
