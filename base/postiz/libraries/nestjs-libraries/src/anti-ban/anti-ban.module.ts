// SPDX-License-Identifier: AGPL-3.0-or-later
import { Global, Module } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { DatabaseModule } from '@gitroom/nestjs-libraries/database/prisma/database.module';
import { AppConfigModule } from '@gitroom/nestjs-libraries/app-config/app-config.module';
import { XCostModule } from '@gitroom/nestjs-libraries/x-cost/x-cost.module';
import { ContentSpinner } from '@gitroom/nestjs-libraries/anti-ban/content-spinner';
import { RateGovernor } from '@gitroom/nestjs-libraries/anti-ban/rate-governor';
import { VolumeRamp } from '@gitroom/nestjs-libraries/anti-ban/volume-ramp';
import { AccountHealthMonitor } from '@gitroom/nestjs-libraries/anti-ban/health-monitor';
import { AntiBanService } from '@gitroom/nestjs-libraries/anti-ban/anti-ban.service';
import { SchedulingRepository } from '@gitroom/nestjs-libraries/anti-ban/scheduling.repository';
import { SchedulingService } from '@gitroom/nestjs-libraries/anti-ban/scheduling.service';
import { SchedulingWorker } from '@gitroom/nestjs-libraries/anti-ban/scheduling.worker';

@Global()
@Module({
  imports: [
    DatabaseModule,
    AppConfigModule,
    XCostModule,
    ScheduleModule.forRoot(), // enables @Cron on SchedulingWorker
  ],
  providers: [
    ContentSpinner,
    RateGovernor,
    VolumeRamp,
    AccountHealthMonitor,
    AntiBanService,
    SchedulingRepository,
    SchedulingService,
    SchedulingWorker,
  ],
  exports: [
    AntiBanService,
    SchedulingService,
    RateGovernor,
    VolumeRamp,
    AccountHealthMonitor,
  ],
})
export class AntiBanModule {}
