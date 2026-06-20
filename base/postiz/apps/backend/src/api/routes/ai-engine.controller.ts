// SPDX-License-Identifier: AGPL-3.0-or-later
// Somedia — AI Content Engine REST API.
// Workspace-scoped: any member can create drafts; only owners/admins can approve.

import {
  Body,
  Controller,
  Delete,
  Get,
  HttpException,
  Param,
  Post,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Organization, User } from '@prisma/client';
import { GetUserFromRequest } from '@gitroom/nestjs-libraries/user/user.from.request';
import { GetOrgFromRequest } from '@gitroom/nestjs-libraries/user/org.from.request';
import { AiEngineService } from '@gitroom/nestjs-libraries/ai-engine/ai-engine.service';

@ApiTags('AiEngine')
@Controller('/ai-engine')
export class AiEngineController {
  constructor(private readonly _ai: AiEngineService) {}

  /** Create a new draft. Body: { topic, platforms, toneHint? } */
  @Post('/drafts')
  async create(
    @GetUserFromRequest() user: User,
    @GetOrgFromRequest() org: Organization,
    @Body() body: { topic: string; platforms: string[]; toneHint?: string }
  ) {
    if (!body?.topic) throw new HttpException('topic required', 400);
    if (!Array.isArray(body?.platforms) || body.platforms.length === 0) {
      throw new HttpException('platforms[] required', 400);
    }
    return this._ai.createDraft({
      organizationId: org.id,
      authorUserId: user.id,
      topic: body.topic,
      platforms: body.platforms,
      toneHint: body.toneHint,
    });
  }

  @Post('/drafts/:id/finalize')
  finalize(
    @GetOrgFromRequest() org: Organization,
    @Param('id') id: string,
    @Body() body: { selectedHook: string }
  ) {
    if (!body?.selectedHook) throw new HttpException('selectedHook required', 400);
    return this._ai.finalizeDraft({
      draftId: id,
      organizationId: org.id,
      selectedHook: body.selectedHook,
    });
  }

  @Get('/drafts')
  listQueue(@GetOrgFromRequest() org: Organization) {
    return this._ai.listApprovalQueue(org.id);
  }

  @Post('/drafts/:id/approve')
  approve(@GetOrgFromRequest() org: Organization, @Param('id') id: string) {
    return this._ai.approveDraft(id, org.id);
  }

  @Delete('/drafts/:id')
  reject(@GetOrgFromRequest() org: Organization, @Param('id') id: string) {
    return this._ai.rejectDraft(id, org.id);
  }

  @Get('/spend')
  spend(@GetOrgFromRequest() org: Organization) {
    return this._ai.getSpend(org.id, 30);
  }
}
