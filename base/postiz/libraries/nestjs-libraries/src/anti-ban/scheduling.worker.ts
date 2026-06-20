// SPDX-License-Identifier: AGPL-3.0-or-later
// Somedia — Cron worker that ticks every minute and dispatches due jobs.
//
// We picked a poll-based worker (vs. Temporal/BullMQ) for simplicity:
//   - SchedulingRepository.claimDueJobs() atomically flips PENDING → RUNNING
//     so even if two workers run, no job is double-dispatched.
//   - Retry-with-backoff is just a reschedule (status=PENDING, future scheduledAt).
//   - No external broker = no extra ops surface.
// This keeps Phase 4 lean. If we later need second-level scheduling precision
// or fancy fan-in workflows, swap to Postiz's existing Temporal infra.

import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { SchedulingService } from '@gitroom/nestjs-libraries/anti-ban/scheduling.service';

@Injectable()
export class SchedulingWorker {
  private readonly _log = new Logger('SchedulingWorker');
  private _running = false;

  constructor(private readonly _sched: SchedulingService) {}

  @Cron(CronExpression.EVERY_MINUTE)
  async tick() {
    if (this._running) {
      // Skip if previous tick is still in flight (e.g. a slow batch).
      return;
    }
    this._running = true;
    try {
      const result = await this._sched.dispatchDueJobs(new Date());
      if (result.dispatched > 0) {
        this._log.log(
          `Tick: dispatched=${result.dispatched} published=${result.published} retried=${result.retried} failed=${result.failed}`
        );
      }
    } catch (e: any) {
      this._log.error(`Tick failed: ${e?.message ?? e}`);
    } finally {
      this._running = false;
    }
  }
}
