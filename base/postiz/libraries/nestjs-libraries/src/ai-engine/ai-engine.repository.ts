// SPDX-License-Identifier: AGPL-3.0-or-later
import { Injectable } from '@nestjs/common';
import { PrismaRepository } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import {
  AiDraftStatus,
  AiGenerationType,
  Prisma,
} from '@prisma/client';
import { LlmCallResult } from '@gitroom/nestjs-libraries/ai-engine/llm-router';

@Injectable()
export class AiEngineRepository {
  constructor(
    private readonly _drafts: PrismaRepository<'aiDraft'>,
    private readonly _gen: PrismaRepository<'aiGeneration'>
  ) {}

  createDraft(input: {
    organizationId: string;
    authorUserId: string;
    topic: string;
    platforms: string[];
    toneHint?: string;
  }) {
    return this._drafts.model.aiDraft.create({
      data: {
        organizationId: input.organizationId,
        authorUserId: input.authorUserId,
        topic: input.topic,
        platforms: input.platforms,
        toneHint: input.toneHint,
        status: AiDraftStatus.GENERATING,
      },
    });
  }

  getDraft(id: string, organizationId: string) {
    return this._drafts.model.aiDraft.findFirst({
      where: { id, organizationId },
    });
  }

  listForApproval(organizationId: string, opts: { limit?: number; status?: AiDraftStatus } = {}) {
    return this._drafts.model.aiDraft.findMany({
      where: {
        organizationId,
        status: opts.status ?? AiDraftStatus.READY,
      },
      orderBy: { createdAt: 'desc' },
      take: opts.limit ?? 50,
    });
  }

  updateDraft(id: string, organizationId: string, data: Prisma.AiDraftUpdateInput) {
    // Scoped update: re-read to enforce org boundary, then update by id.
    return this._drafts.model.aiDraft.updateMany({
      where: { id, organizationId },
      data,
    });
  }

  /** Append a generation record from an LlmCallResult. */
  logGeneration(
    organizationId: string,
    type: AiGenerationType,
    prompt: string,
    res: LlmCallResult,
    draftId?: string,
    errorMessage?: string
  ) {
    return this._gen.model.aiGeneration.create({
      data: {
        organizationId,
        draftId: draftId ?? null,
        type,
        provider: res.provider,
        model: res.model,
        tier: res.tier,
        prompt: prompt.slice(0, 8000), // cap to keep DB lean
        output: res.output?.slice(0, 16000) ?? null,
        inputTokens: res.inputTokens ?? null,
        outputTokens: res.outputTokens ?? null,
        costMicroUsd: res.costMicroUsd ?? null,
        durationMs: res.durationMs,
        errorMessage: errorMessage ?? null,
      },
    });
  }

  /** Sum the spend per org across a date window. */
  async sumSpend(organizationId: string, since?: Date) {
    const where: Prisma.AiGenerationWhereInput = { organizationId };
    if (since) where.createdAt = { gte: since };
    const agg = await this._gen.model.aiGeneration.aggregate({
      where,
      _sum: { costMicroUsd: true, inputTokens: true, outputTokens: true },
    });
    return agg._sum;
  }
}
