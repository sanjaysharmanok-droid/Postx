// SPDX-License-Identifier: AGPL-3.0-or-later
import { Injectable } from '@nestjs/common';
import { PrismaRepository } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { Prisma, ScheduledJobStatus } from '@prisma/client';

@Injectable()
export class SchedulingRepository {
  constructor(
    private readonly _jobs: PrismaRepository<'scheduledJob'>
  ) {}

  createMany(rows: Prisma.ScheduledJobCreateManyInput[]) {
    return this._jobs.model.scheduledJob.createMany({ data: rows });
  }

  list(orgId: string, opts: { from?: Date; to?: Date; limit?: number } = {}) {
    return this._jobs.model.scheduledJob.findMany({
      where: {
        organizationId: orgId,
        ...(opts.from || opts.to
          ? {
              scheduledAt: {
                ...(opts.from ? { gte: opts.from } : {}),
                ...(opts.to ? { lte: opts.to } : {}),
              },
            }
          : {}),
      },
      orderBy: { scheduledAt: 'asc' },
      take: opts.limit ?? 200,
    });
  }

  findById(id: string, orgId: string) {
    return this._jobs.model.scheduledJob.findFirst({
      where: { id, organizationId: orgId },
    });
  }

  /** Pick up all PENDING jobs whose scheduledAt is in the past, atomically
   *  flipping them to RUNNING so two workers can't grab the same job. */
  async claimDueJobs(now: Date, batchLimit = 25) {
    // Pick up to N candidate ids first.
    const candidates = await this._jobs.model.scheduledJob.findMany({
      where: { status: ScheduledJobStatus.PENDING, scheduledAt: { lte: now } },
      orderBy: { scheduledAt: 'asc' },
      take: batchLimit,
      select: { id: true },
    });
    if (!candidates.length) return [];
    const ids = candidates.map((c) => c.id);
    // Atomic flip: only IDs still PENDING get marked RUNNING.
    await this._jobs.model.scheduledJob.updateMany({
      where: { id: { in: ids }, status: ScheduledJobStatus.PENDING },
      data: { status: ScheduledJobStatus.RUNNING, attempts: { increment: 1 } },
    });
    // Return the (now-running) rows.
    return this._jobs.model.scheduledJob.findMany({
      where: { id: { in: ids }, status: ScheduledJobStatus.RUNNING },
    });
  }

  markPublished(id: string, externalPostId: string | null) {
    return this._jobs.model.scheduledJob.update({
      where: { id },
      data: {
        status: ScheduledJobStatus.PUBLISHED,
        publishedAt: new Date(),
        externalPostId,
        errorMessage: null,
      },
    });
  }

  markFailed(id: string, errorMessage: string, retry: boolean) {
    return this._jobs.model.scheduledJob.update({
      where: { id },
      data: {
        status: retry ? ScheduledJobStatus.PENDING : ScheduledJobStatus.FAILED,
        errorMessage: errorMessage.slice(0, 1000),
      },
    });
  }

  /** Reschedule a job for a future time (used by retry-with-backoff). */
  reschedule(id: string, nextAt: Date, errorMessage: string) {
    return this._jobs.model.scheduledJob.update({
      where: { id },
      data: {
        status: ScheduledJobStatus.PENDING,
        scheduledAt: nextAt,
        errorMessage: errorMessage.slice(0, 1000),
      },
    });
  }

  markCancelled(id: string, orgId: string) {
    return this._jobs.model.scheduledJob.updateMany({
      where: { id, organizationId: orgId, status: { in: [ScheduledJobStatus.PENDING, ScheduledJobStatus.HELD] } },
      data: { status: ScheduledJobStatus.CANCELLED },
    });
  }
}
