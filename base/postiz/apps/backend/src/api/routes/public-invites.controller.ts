// SPDX-License-Identifier: AGPL-3.0-or-later
// Somedia — Public (no-auth) invite preview. Used by the unauthenticated
// landing page so a recipient can see "X invited you to Y" before deciding
// to sign in / register.

import { Controller, Get, Param } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { InvitesService } from '@gitroom/nestjs-libraries/invites/invites.service';

@ApiTags('PublicInvites')
@Controller('/public-invites')
export class PublicInvitesController {
  constructor(private readonly _invites: InvitesService) {}

  @Get('/preview/:token')
  preview(@Param('token') token: string) {
    return this._invites.preview(token);
  }
}
