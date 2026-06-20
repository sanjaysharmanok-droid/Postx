// SPDX-License-Identifier: AGPL-3.0-or-later
import { Global, Module } from '@nestjs/common';
import { DatabaseModule } from '@gitroom/nestjs-libraries/database/prisma/database.module';
import { AppConfigRepository } from '@gitroom/nestjs-libraries/app-config/app-config.repository';
import { AppConfigService } from '@gitroom/nestjs-libraries/app-config/app-config.service';
import { AppConfigEnvLoader } from '@gitroom/nestjs-libraries/app-config/app-config.env-loader';

@Global()
@Module({
  imports: [DatabaseModule],
  providers: [AppConfigRepository, AppConfigService, AppConfigEnvLoader],
  exports: [AppConfigService],
})
export class AppConfigModule {}
