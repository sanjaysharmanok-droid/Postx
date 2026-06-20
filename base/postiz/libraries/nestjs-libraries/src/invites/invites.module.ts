// SPDX-License-Identifier: AGPL-3.0-or-later
import { Global, Module } from '@nestjs/common';
import { DatabaseModule } from '@gitroom/nestjs-libraries/database/prisma/database.module';
import { InvitesService } from '@gitroom/nestjs-libraries/invites/invites.service';

@Global()
@Module({
  imports: [DatabaseModule],
  providers: [InvitesService],
  exports: [InvitesService],
})
export class InvitesModule {}
