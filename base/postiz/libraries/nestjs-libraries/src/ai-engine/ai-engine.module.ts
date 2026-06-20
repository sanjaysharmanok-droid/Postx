// SPDX-License-Identifier: AGPL-3.0-or-later
import { Global, Module } from '@nestjs/common';
import { DatabaseModule } from '@gitroom/nestjs-libraries/database/prisma/database.module';
import { AppConfigModule } from '@gitroom/nestjs-libraries/app-config/app-config.module';
import { AiEngineRepository } from '@gitroom/nestjs-libraries/ai-engine/ai-engine.repository';
import { AiEngineService } from '@gitroom/nestjs-libraries/ai-engine/ai-engine.service';

@Global()
@Module({
  imports: [DatabaseModule, AppConfigModule],
  providers: [AiEngineRepository, AiEngineService],
  exports: [AiEngineService],
})
export class AiEngineModule {}
