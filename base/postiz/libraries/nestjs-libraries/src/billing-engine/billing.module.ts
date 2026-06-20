// SPDX-License-Identifier: AGPL-3.0-or-later
import { Global, Module } from '@nestjs/common';
import { DatabaseModule } from '@gitroom/nestjs-libraries/database/prisma/database.module';
import { AppConfigModule } from '@gitroom/nestjs-libraries/app-config/app-config.module';
import { BillingService } from '@gitroom/nestjs-libraries/billing-engine/billing.service';

@Global()
@Module({
  imports: [DatabaseModule, AppConfigModule],
  providers: [BillingService],
  exports: [BillingService],
})
export class BillingEngineModule {}
