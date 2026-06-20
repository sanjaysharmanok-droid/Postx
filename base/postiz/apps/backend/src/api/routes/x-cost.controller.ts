// SPDX-License-Identifier: AGPL-3.0-or-later
// Somedia — X (Twitter) cost + budget API.
//   GET  /x-cost/spend          → current month breakdown + cap remaining
//   POST /x-cost/estimate       → estimate cost of a prospective caption
//   GET  /x-cost/budget         → current cap (USD)
//   POST /x-cost/budget         → set cap (operator/owner)
// Workspace-scoped.

import {
  Body,
  Controller,
  Get,
  HttpException,
  Post,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { AppConfigScope, Organization, User } from '@prisma/client';
import { GetUserFromRequest } from '@gitroom/nestjs-libraries/user/user.from.request';
import { GetOrgFromRequest } from '@gitroom/nestjs-libraries/user/org.from.request';
import {
  classifyXPost,
  estimateXCostMicroUsd,
  XCostService,
} from '@gitroom/nestjs-libraries/x-cost/x-cost';
import { AppConfigService } from '@gitroom/nestjs-libraries/app-config/app-config.service';

@ApiTags('XCost')
@Controller('/x-cost')
export class XCostController {
  constructor(
    private readonly _xCost: XCostService,
    private readonly _config: AppConfigService
  ) {}

  @Get('/spend')
  spend(@GetOrgFromRequest() org: Organization) {
    return this._xCost.monthBreakdown(org.id);
  }

  @Post('/estimate')
  estimate(@Body() body: { caption: string }) {
    if (typeof body?.caption !== 'string') {
      throw new HttpException('caption required', 400);
    }
    const type = classifyXPost(body.caption);
    const microUsd = estimateXCostMicroUsd(body.caption);
    return {
      type,
      costMicroUsd: microUsd,
      costUsd: microUsd / 1_000_000,
      hint:
        type === 'LINK'
          ? 'This post contains a URL — X charges ~13× the regular rate (~$0.20). Consider removing the link or moving the link to a reply.'
          : 'Regular text/media post (~$0.015).',
    };
  }

  @Get('/budget')
  async getBudget(@GetOrgFromRequest() org: Organization) {
    const usdRaw = await this._config.tryGetConfig('X_MONTHLY_BUDGET_USD', {
      scope: AppConfigScope.ORGANIZATION,
      organizationId: org.id,
    });
    return { capUsd: usdRaw ? Number(usdRaw) : null };
  }

  @Post('/budget')
  async setBudget(
    @GetUserFromRequest() user: User,
    @GetOrgFromRequest() org: Organization,
    @Body() body: { capUsd: number | null }
  ) {
    // Workspace owner can set their own cap.
    if (body.capUsd == null || body.capUsd === 0) {
      await this._config.unset('X_MONTHLY_BUDGET_USD', {
        scope: AppConfigScope.ORGANIZATION,
        organizationId: org.id,
        updatedById: user.id,
      });
      return { capUsd: null };
    }
    if (typeof body.capUsd !== 'number' || body.capUsd < 0 || body.capUsd > 10_000) {
      throw new HttpException('capUsd must be a number between 0 and 10000', 400);
    }
    await this._config.setConfig('X_MONTHLY_BUDGET_USD', String(body.capUsd), {
      scope: AppConfigScope.ORGANIZATION,
      organizationId: org.id,
      description: 'Monthly cap on X (Twitter) API spend, USD',
      updatedById: user.id,
    });
    return { capUsd: body.capUsd };
  }
}
