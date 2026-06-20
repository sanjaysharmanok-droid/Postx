// SPDX-License-Identifier: AGPL-3.0-or-later
// Somedia — Invite endpoints. Two surfaces:
//   - /invites               (workspace-scoped, behind AuthMiddleware)
//   - /public/invites/...    (no auth — for the invite-accept landing)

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
import { InviteStatus, Organization, SomediaInviteRole, User } from '@prisma/client';
import { GetUserFromRequest } from '@gitroom/nestjs-libraries/user/user.from.request';
import { GetOrgFromRequest } from '@gitroom/nestjs-libraries/user/org.from.request';
import { InvitesService } from '@gitroom/nestjs-libraries/invites/invites.service';

@ApiTags('Invites')
@Controller('/invites')
export class InvitesController {
  constructor(private readonly _invites: InvitesService) {}

  @Post('/')
  async create(
    @GetUserFromRequest() user: User,
    @GetOrgFromRequest() org: Organization,
    @Body() body: { role?: string; email?: string; noteForRecipient?: string; expiresInDays?: number }
  ) {
    const role =
      body.role && Object.values(SomediaInviteRole).includes(body.role as SomediaInviteRole)
        ? (body.role as SomediaInviteRole)
        : SomediaInviteRole.CONNECTOR;
    if (body.expiresInDays != null && (body.expiresInDays < 1 || body.expiresInDays > 30)) {
      throw new HttpException('expiresInDays must be 1..30', 400);
    }
    return this._invites.create({
      organizationId: org.id,
      createdByUserId: user.id,
      role,
      email: body.email,
      noteForRecipient: body.noteForRecipient,
      expiresInDays: body.expiresInDays,
    });
  }

  @Get('/')
  list(@GetOrgFromRequest() org: Organization, @Query('status') status?: string) {
    const s =
      status && Object.values(InviteStatus).includes(status as InviteStatus)
        ? (status as InviteStatus)
        : undefined;
    return this._invites.list(org.id, s);
  }

  @Delete('/:id')
  revoke(@GetOrgFromRequest() org: Organization, @Param('id') id: string) {
    return this._invites.revoke(id, org.id);
  }

  /** Authenticated user accepts an invite token. */
  @Post('/accept/:token')
  accept(@GetUserFromRequest() user: User, @Param('token') token: string) {
    return this._invites.accept(token, user.id, user.email);
  }
}
