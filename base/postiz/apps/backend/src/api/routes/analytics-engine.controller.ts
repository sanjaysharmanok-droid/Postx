// SPDX-License-Identifier: AGPL-3.0-or-later
// Somedia — Analytics dashboard API (workspace-scoped).

import {
  Controller,
  Get,
  Post,
  Query,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Organization } from '@prisma/client';
import { GetOrgFromRequest } from '@gitroom/nestjs-libraries/user/org.from.request';
import { AnalyticsService } from '@gitroom/nestjs-libraries/analytics-engine/analytics.service';
import { AnalyticsCollector } from '@gitroom/nestjs-libraries/analytics-engine/analytics.collector';

@ApiTags('AnalyticsEngine')
@Controller('/analytics-engine')
export class AnalyticsEngineController {
  constructor(
    private readonly _analytics: AnalyticsService,
    private readonly _collector: AnalyticsCollector
  ) {}

  @Get('/summary')
  summary(
    @GetOrgFromRequest() org: Organization,
    @Query('windowDays') windowDays?: string
  ) {
    const days = windowDays ? parseInt(windowDays, 10) : 30;
    return this._analytics.summary(org.id, Math.max(1, Math.min(365, days)));
  }

  @Get('/by-account')
  byAccount(
    @GetOrgFromRequest() org: Organization,
    @Query('windowDays') windowDays?: string
  ) {
    return this._analytics.byAccount(org.id, windowDays ? parseInt(windowDays, 10) : 30);
  }

  @Get('/best-hooks')
  bestHooks(
    @GetOrgFromRequest() org: Organization,
    @Query('windowDays') windowDays?: string,
    @Query('topN') topN?: string
  ) {
    return this._analytics.bestHooks(
      org.id,
      windowDays ? parseInt(windowDays, 10) : 60,
      topN ? parseInt(topN, 10) : 10
    );
  }

  @Get('/best-hours')
  bestHours(
    @GetOrgFromRequest() org: Organization,
    @Query('windowDays') windowDays?: string
  ) {
    return this._analytics.bestHours(org.id, windowDays ? parseInt(windowDays, 10) : 60);
  }

  /** Force a sync now (operator may invoke from the dashboard "Sync now" button). */
  @Post('/sync')
  sync() {
    return this._collector.collectOnce();
  }
}
