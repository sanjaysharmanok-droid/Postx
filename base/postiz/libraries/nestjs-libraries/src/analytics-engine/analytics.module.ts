// SPDX-License-Identifier: AGPL-3.0-or-later
import { Global, Module } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { DatabaseModule } from '@gitroom/nestjs-libraries/database/prisma/database.module';
import { AnalyticsService } from '@gitroom/nestjs-libraries/analytics-engine/analytics.service';
import { AnalyticsCollector } from '@gitroom/nestjs-libraries/analytics-engine/analytics.collector';

@Global()
@Module({
  imports: [DatabaseModule, ScheduleModule.forRoot()],
  providers: [AnalyticsService, AnalyticsCollector],
  exports: [AnalyticsService, AnalyticsCollector],
})
export class AnalyticsEngineModule {}
