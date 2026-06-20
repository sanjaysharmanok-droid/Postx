// SPDX-License-Identifier: AGPL-3.0-or-later
import { Global, Module } from '@nestjs/common';
import { DatabaseModule } from '@gitroom/nestjs-libraries/database/prisma/database.module';
import { AppConfigModule } from '@gitroom/nestjs-libraries/app-config/app-config.module';
import { XCostService } from '@gitroom/nestjs-libraries/x-cost/x-cost';

@Global()
@Module({
  imports: [DatabaseModule, AppConfigModule],
  providers: [XCostService],
  exports: [XCostService],
})
export class XCostModule {}
