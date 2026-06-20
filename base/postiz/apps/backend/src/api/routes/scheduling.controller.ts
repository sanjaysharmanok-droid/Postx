// SPDX-License-Identifier: AGPL-3.0-or-later
// Somedia — Scheduling API. Workspace-scoped.
//
// Two ways to schedule:
//   1. From an approved AiDraft  → POST /scheduling/from-draft/:draftId
//   2. From a hand-written caption → POST /scheduling/manual

import {
  Body,
  Controller,
  Delete,
  Get,
  HttpException,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { AiDraftStatus, Organization } from '@prisma/client';
import { GetOrgFromRequest } from '@gitroom/nestjs-libraries/user/org.from.request';
import { PrismaRepository } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { SchedulingService } from '@gitroom/nestjs-libraries/anti-ban/scheduling.service';
import { BillingService } from '@gitroom/nestjs-libraries/billing-engine/billing.service';

interface ScheduleTarget {
  integrationId: string;
}

@ApiTags('Scheduling')
@Controller('/scheduling')
export class SchedulingController {
  constructor(
    private readonly _sched: SchedulingService,
    private readonly _drafts: PrismaRepository<'aiDraft'>,
    private readonly _integrations: PrismaRepository<'integration'>,
    private readonly _billing: BillingService
  ) {}

  /**
   * Schedule an approved AiDraft to selected accounts at a given baseTime.
   * The anti-ban pipeline produces per-account variations + jittered times.
   */
  @Post('/from-draft/:draftId')
  async fromDraft(
    @GetOrgFromRequest() org: Organization,
    @Param('draftId') draftId: string,
    @Body()
    body: {
      targets: ScheduleTarget[];
      baseTime?: string;        // ISO; defaults to now+5min
      sourceUrls?: string[];
      mediaLicense?: string;
    }
  ) {
    if (!Array.isArray(body?.targets) || body.targets.length === 0) {
      throw new HttpException('targets[] required', 400);
    }
    const draft = await this._drafts.model.aiDraft.findFirst({
      where: { id: draftId, organizationId: org.id },
    });
    if (!draft) throw new HttpException('Draft not found', 404);
    if (draft.status !== AiDraftStatus.APPROVED) {
      throw new HttpException(`Draft must be APPROVED (currently ${draft.status})`, 400);
    }
    if (!draft.caption) {
      throw new HttpException('Draft has no caption', 400);
    }

    const targets = await this._loadTargets(org.id, body.targets);
    const baseTime = body.baseTime ? new Date(body.baseTime) : new Date(Date.now() + 5 * 60 * 1000);

    // Plan-limit pre-flight (before anti-ban pipeline runs).
    const dailyOk = await this._billing.canSchedulePosts(org.id, targets.length);
    if (!dailyOk.allowed) {
      throw new HttpException(`Plan daily limit: ${dailyOk.reason}`, 402);
    }

    return this._sched.schedule({
      organizationId: org.id,
      baseCaption: draft.caption,
      mediaUrls: [],            // image agent not wired yet; manual flow can pass URLs
      baseTime,
      targets,
      hook: draft.selectedHook ?? undefined,
      draftId: draft.id,
      sourceUrls: body.sourceUrls,
      mediaLicense: body.mediaLicense,
    });
  }

  @Post('/manual')
  async manual(
    @GetOrgFromRequest() org: Organization,
    @Body()
    body: {
      caption: string;
      mediaUrls?: string[];
      targets: ScheduleTarget[];
      baseTime?: string;
      sourceUrls?: string[];
      mediaLicense?: string;
    }
  ) {
    if (!body?.caption?.trim()) throw new HttpException('caption required', 400);
    if (!Array.isArray(body?.targets) || body.targets.length === 0) {
      throw new HttpException('targets[] required', 400);
    }
    const targets = await this._loadTargets(org.id, body.targets);
    const baseTime = body.baseTime ? new Date(body.baseTime) : new Date(Date.now() + 5 * 60 * 1000);
    const dailyOk = await this._billing.canSchedulePosts(org.id, targets.length);
    if (!dailyOk.allowed) {
      throw new HttpException(`Plan daily limit: ${dailyOk.reason}`, 402);
    }
    return this._sched.schedule({
      organizationId: org.id,
      baseCaption: body.caption,
      mediaUrls: body.mediaUrls ?? [],
      baseTime,
      targets,
      sourceUrls: body.sourceUrls,
      mediaLicense: body.mediaLicense,
    });
  }

  @Get('/jobs')
  list(
    @GetOrgFromRequest() org: Organization,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('limit') limit?: string
  ) {
    return this._sched.list(org.id, {
      from: from ? new Date(from) : undefined,
      to: to ? new Date(to) : undefined,
      limit: limit ? parseInt(limit, 10) : undefined,
    });
  }

  @Delete('/jobs/:id')
  cancel(@GetOrgFromRequest() org: Organization, @Param('id') id: string) {
    return this._sched.cancel(id, org.id);
  }

  // ---- private --------------------------------------------------------------

  private async _loadTargets(orgId: string, requested: ScheduleTarget[]) {
    const ids = requested.map((t) => t.integrationId).filter(Boolean);
    if (!ids.length) throw new HttpException('targets[].integrationId required', 400);
    const rows = await this._integrations.model.integration.findMany({
      where: { id: { in: ids }, organizationId: orgId },
    });
    if (rows.length !== ids.length) {
      throw new HttpException(
        'Some integrations not found in this workspace',
        400
      );
    }
    return rows.map((i) => ({
      integrationId: i.id,
      platform: i.providerIdentifier,
      accountLabel: i.profile ?? i.name ?? i.providerIdentifier,
      audienceHint: undefined,
    }));
  }
}
