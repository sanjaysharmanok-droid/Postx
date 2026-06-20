// SPDX-License-Identifier: AGPL-3.0-or-later
// Somedia — Billing service: plan lifecycle + limit checks.
//
// Limit checks (called by scheduling-controller before anti-ban runs):
//   - canConnectAnotherAccount(orgId)  — account-cap gate
//   - canSchedulePosts(orgId, count)   — daily-post-cap gate (uses RateUsage SUM)
//
// Razorpay webhook validation lives in `razorpay.webhook.ts`.

import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import {
  SomediaPlan,
  SomediaPlanTier,
  SubscriptionStatus,
  BillingProvider,
} from '@prisma/client';
import { PrismaRepository } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { PLAN_TIER_DEFAULTS } from '@gitroom/nestjs-libraries/billing-engine/plan-limits';
import { monthBucket } from '@gitroom/nestjs-libraries/x-cost/x-cost';

@Injectable()
export class BillingService {
  private readonly _log = new Logger('BillingService');

  constructor(
    private readonly _plans: PrismaRepository<'somediaPlan'>,
    private readonly _events: PrismaRepository<'somediaBillingEvent'>,
    private readonly _integrations: PrismaRepository<'integration'>,
    private readonly _rateUsage: PrismaRepository<'rateUsage'>,
    private readonly _xCosts: PrismaRepository<'xPostCost'>,
    private readonly _aiGen: PrismaRepository<'aiGeneration'>
  ) {}

  /** Get or auto-create a TRIAL plan on first read. */
  async getPlan(organizationId: string): Promise<SomediaPlan> {
    const existing = await this._plans.model.somediaPlan.findUnique({
      where: { organizationId },
    });
    if (existing) return existing;
    const defaults = PLAN_TIER_DEFAULTS.TRIAL;
    const trialEnd = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000);
    return this._plans.model.somediaPlan.create({
      data: {
        organizationId,
        tier: SomediaPlanTier.TRIAL,
        status: SubscriptionStatus.TRIALING,
        provider: BillingProvider.MANUAL,
        maxConnectedAccounts: defaults.maxConnectedAccounts,
        maxPostsPerDay: defaults.maxPostsPerDay,
        maxAiCostUsdPerMonth: defaults.maxAiCostUsdPerMonth,
        maxXSpendUsdPerMonth: defaults.maxXSpendUsdPerMonth,
        trialEndsAt: trialEnd,
        currentPeriodEnd: trialEnd,
      },
    });
  }

  async setPlan(
    organizationId: string,
    tier: SomediaPlanTier,
    overrides: Partial<{
      status: SubscriptionStatus;
      provider: BillingProvider;
      externalSubscriptionId: string;
      externalCustomerId: string;
      currentPeriodStart: Date;
      currentPeriodEnd: Date;
      cancelAtPeriodEnd: boolean;
    }> = {}
  ) {
    const defaults = PLAN_TIER_DEFAULTS[tier];
    const plan = await this.getPlan(organizationId);
    return this._plans.model.somediaPlan.update({
      where: { id: plan.id },
      data: {
        tier,
        // Apply tier defaults — operator can later edit individual limits in the DB if needed.
        maxConnectedAccounts: defaults.maxConnectedAccounts,
        maxPostsPerDay: defaults.maxPostsPerDay,
        maxAiCostUsdPerMonth: defaults.maxAiCostUsdPerMonth,
        maxXSpendUsdPerMonth: defaults.maxXSpendUsdPerMonth,
        ...overrides,
      },
    });
  }

  /** Returns true if the workspace is allowed to connect another account. */
  async canConnectAnotherAccount(organizationId: string) {
    const plan = await this.getPlan(organizationId);
    const count = await this._integrations.model.integration.count({
      where: { organizationId, deletedAt: null },
    });
    return {
      allowed: count < plan.maxConnectedAccounts,
      used: count,
      cap: plan.maxConnectedAccounts,
      reason: count >= plan.maxConnectedAccounts
        ? `Plan ${plan.tier} allows ${plan.maxConnectedAccounts} accounts; you have ${count}.`
        : undefined,
    };
  }

  /**
   * Returns true if the workspace can schedule N more posts today (UTC day).
   * Sums all integrations' RateUsage in the last 24h.
   */
  async canSchedulePosts(organizationId: string, addCount: number) {
    const plan = await this.getPlan(organizationId);
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const integrations = await this._integrations.model.integration.findMany({
      where: { organizationId, deletedAt: null },
      select: { id: true },
    });
    const ids = integrations.map((i) => i.id);
    if (ids.length === 0) return { allowed: addCount === 0, used: 0, cap: plan.maxPostsPerDay };
    const rows = await this._rateUsage.model.rateUsage.findMany({
      where: { integrationId: { in: ids }, windowStart: { gte: since } },
      select: { postsCount: true },
    });
    const used = rows.reduce((s, r) => s + r.postsCount, 0);
    return {
      allowed: used + addCount <= plan.maxPostsPerDay,
      used,
      cap: plan.maxPostsPerDay,
      reason:
        used + addCount > plan.maxPostsPerDay
          ? `Plan ${plan.tier} allows ${plan.maxPostsPerDay} posts/day; you've used ${used} and want ${addCount} more.`
          : undefined,
    };
  }

  /** Usage meter — used by the dashboard. */
  async usage(organizationId: string) {
    const plan = await this.getPlan(organizationId);
    const accountsCount = await this._integrations.model.integration.count({
      where: { organizationId, deletedAt: null },
    });
    const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const since30d = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

    const integrations = await this._integrations.model.integration.findMany({
      where: { organizationId, deletedAt: null },
      select: { id: true },
    });
    const ids = integrations.map((i) => i.id);
    const [rows, xAgg, aiAgg] = await Promise.all([
      ids.length
        ? this._rateUsage.model.rateUsage.findMany({
            where: { integrationId: { in: ids }, windowStart: { gte: since24h } },
            select: { postsCount: true },
          })
        : Promise.resolve([] as { postsCount: number }[]),
      this._xCosts.model.xPostCost.aggregate({
        where: { organizationId, monthBucket: monthBucket() },
        _sum: { costMicroUsd: true },
      }),
      this._aiGen.model.aiGeneration.aggregate({
        where: { organizationId, createdAt: { gte: since30d } },
        _sum: { costMicroUsd: true },
      }),
    ]);
    const postsToday = rows.reduce((s, r) => s + r.postsCount, 0);
    const xSpendUsd = (xAgg._sum.costMicroUsd ?? 0) / 1_000_000;
    const aiSpendUsd = (aiAgg._sum.costMicroUsd ?? 0) / 1_000_000;

    return {
      plan: {
        tier: plan.tier,
        status: plan.status,
        provider: plan.provider,
        trialEndsAt: plan.trialEndsAt,
        currentPeriodEnd: plan.currentPeriodEnd,
      },
      limits: {
        maxConnectedAccounts: plan.maxConnectedAccounts,
        maxPostsPerDay: plan.maxPostsPerDay,
        maxAiCostUsdPerMonth: plan.maxAiCostUsdPerMonth,
        maxXSpendUsdPerMonth: plan.maxXSpendUsdPerMonth,
      },
      usage: {
        accounts: accountsCount,
        postsToday,
        xSpendUsdThisMonth: xSpendUsd,
        aiSpendUsdLast30d: aiSpendUsd,
      },
    };
  }

  /** Used by Razorpay webhook handler. Idempotent on externalEventId. */
  async logBillingEvent(input: {
    planId: string;
    provider: BillingProvider;
    externalEventId?: string;
    eventType: string;
    payload: any;
    signatureValid: boolean;
  }) {
    if (input.externalEventId) {
      const exists = await this._events.model.somediaBillingEvent.findUnique({
        where: { externalEventId: input.externalEventId },
      });
      if (exists) return exists;
    }
    return this._events.model.somediaBillingEvent.create({
      data: {
        planId: input.planId,
        provider: input.provider,
        externalEventId: input.externalEventId ?? null,
        eventType: input.eventType,
        payload: input.payload,
        signatureValid: input.signatureValid,
      },
    });
  }

  /** Mark a plan ACTIVE (called from a successful Razorpay subscription.charged event). */
  async markActive(planId: string, externalSubscriptionId: string, periodEnd: Date) {
    return this._plans.model.somediaPlan.update({
      where: { id: planId },
      data: {
        status: SubscriptionStatus.ACTIVE,
        externalSubscriptionId,
        currentPeriodStart: new Date(),
        currentPeriodEnd: periodEnd,
      },
    });
  }

  async markCancelled(planId: string) {
    return this._plans.model.somediaPlan.update({
      where: { id: planId },
      data: { status: SubscriptionStatus.CANCELLED, cancelAtPeriodEnd: true },
    });
  }

  async markPastDue(planId: string) {
    return this._plans.model.somediaPlan.update({
      where: { id: planId },
      data: { status: SubscriptionStatus.PAST_DUE },
    });
  }
}
