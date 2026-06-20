// SPDX-License-Identifier: AGPL-3.0-or-later
// Somedia — Billing API (workspace-scoped). The Razorpay webhook lives in a
// separate controller because it must be unauthenticated.

import { Body, Controller, Get, HttpException, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Organization, SomediaPlanTier, User } from '@prisma/client';
import { GetUserFromRequest } from '@gitroom/nestjs-libraries/user/user.from.request';
import { GetOrgFromRequest } from '@gitroom/nestjs-libraries/user/org.from.request';
import { BillingService } from '@gitroom/nestjs-libraries/billing-engine/billing.service';
import { PLAN_TIER_DEFAULTS } from '@gitroom/nestjs-libraries/billing-engine/plan-limits';

@ApiTags('SomediaBilling')
@Controller('/somedia-billing')
export class SomediaBillingController {
  constructor(private readonly _billing: BillingService) {}

  @Get('/plans')
  plans() {
    return Object.entries(PLAN_TIER_DEFAULTS).map(([tier, defaults]) => ({
      tier,
      ...defaults,
    }));
  }

  @Get('/usage')
  usage(@GetOrgFromRequest() org: Organization) {
    return this._billing.usage(org.id);
  }

  /**
   * Operator-only manual upgrade. In production, this is the path for
   * lifetime / friends-and-family upgrades. Customer-driven upgrades go
   * through Razorpay → webhook (separate controller).
   */
  @Post('/manual-set-tier')
  async manualSet(
    @GetUserFromRequest() user: User,
    @GetOrgFromRequest() org: Organization,
    @Body() body: { tier: string }
  ) {
    if (!user?.isSuperAdmin) {
      throw new HttpException('Operator-only', 403);
    }
    const tier = body.tier as SomediaPlanTier;
    if (!Object.values(SomediaPlanTier).includes(tier)) {
      throw new HttpException(`Unknown tier ${body.tier}`, 400);
    }
    return this._billing.setPlan(org.id, tier, { provider: 'MANUAL' as any });
  }
}
