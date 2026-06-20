// SPDX-License-Identifier: AGPL-3.0-or-later
// Somedia — AI Engine orchestration service.
// Owns the AiDraft lifecycle and runs the LangGraph-style pipeline.

import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import {
  AiDraftStatus,
  AiGenerationType,
} from '@prisma/client';
import { AppConfigService } from '@gitroom/nestjs-libraries/app-config/app-config.service';
import { AiEngineRepository } from '@gitroom/nestjs-libraries/ai-engine/ai-engine.repository';
import { LlmRouter } from '@gitroom/nestjs-libraries/ai-engine/llm-router';
import {
  PipelineState,
  PipelineTraceEntry,
  runCaptionAndQa,
  runIdeaAndHooks,
} from '@gitroom/nestjs-libraries/ai-engine/pipeline';

@Injectable()
export class AiEngineService {
  private readonly _router: LlmRouter;

  constructor(
    private readonly _repo: AiEngineRepository,
    private readonly _config: AppConfigService
  ) {
    this._router = new LlmRouter(this._config);
  }

  /** Create draft + run idea + hooks step. Returns the persisted draft. */
  async createDraft(input: {
    organizationId: string;
    authorUserId: string;
    topic: string;
    platforms: string[];
    toneHint?: string;
  }) {
    if (!input.topic?.trim()) throw new BadRequestException('topic is required');
    if (!input.platforms?.length) throw new BadRequestException('at least one platform required');

    const draft = await this._repo.createDraft(input);

    const state: PipelineState = {
      organizationId: input.organizationId,
      topic: input.topic,
      platforms: input.platforms,
      toneHint: input.toneHint,
      trace: [],
    };

    try {
      await runIdeaAndHooks(state, this._router);
      await this._persistTrace(state, draft.id);
      await this._repo.updateDraft(draft.id, input.organizationId, {
        idea: state.idea as any,
        hooks: state.hooks as any,
        // status stays GENERATING — caller will choose a hook → caption → READY.
      });
    } catch (e: any) {
      // Persist whatever trace was captured before the failure
      await this._persistTrace(state, draft.id);
      await this._repo.updateDraft(draft.id, input.organizationId, {
        status: AiDraftStatus.FAILED,
        errorMessage: e?.message?.slice(0, 1000) ?? 'unknown',
      });
      // Surface the human-readable cause to the caller (controller will translate to 4xx/5xx).
      throw new BadRequestException(`AI draft failed: ${e?.message?.slice(0, 240) ?? 'unknown'}`);
    }

    const fresh = await this._repo.getDraft(draft.id, input.organizationId);
    return fresh!;
  }

  /** Step 2: pick a hook and generate caption + run QA. */
  async finalizeDraft(input: {
    draftId: string;
    organizationId: string;
    selectedHook: string;
  }) {
    const draft = await this._repo.getDraft(input.draftId, input.organizationId);
    if (!draft) throw new NotFoundException('Draft not found');
    if (!draft.hooks || !Array.isArray(draft.hooks)) {
      throw new BadRequestException('Draft has no hooks yet — call createDraft first');
    }

    const state: PipelineState = {
      organizationId: input.organizationId,
      topic: draft.topic,
      platforms: draft.platforms as string[],
      toneHint: draft.toneHint ?? undefined,
      idea: draft.idea as any,
      hooks: draft.hooks as any,
      selectedHook: input.selectedHook,
      trace: [],
    };

    try {
      await runCaptionAndQa(state, this._router);
      await this._persistTrace(state, draft.id);
      await this._repo.updateDraft(draft.id, input.organizationId, {
        selectedHook: state.selectedHook,
        caption: state.caption,
        qaReport: state.qa as any,
        status: AiDraftStatus.READY,
      });
    } catch (e: any) {
      await this._persistTrace(state, draft.id);
      await this._repo.updateDraft(draft.id, input.organizationId, {
        status: AiDraftStatus.FAILED,
        errorMessage: e?.message?.slice(0, 1000) ?? 'unknown',
      });
      throw new BadRequestException(`Finalize failed: ${e?.message?.slice(0, 240) ?? 'unknown'}`);
    }

    const fresh = await this._repo.getDraft(draft.id, input.organizationId);
    return fresh!;
  }

  /** Approval queue: drafts waiting for a human review. */
  listApprovalQueue(organizationId: string) {
    return this._repo.listForApproval(organizationId);
  }

  /** Mark a draft approved. The actual conversion to a Postiz Post happens in the controller layer. */
  async approveDraft(draftId: string, organizationId: string) {
    const draft = await this._repo.getDraft(draftId, organizationId);
    if (!draft) throw new NotFoundException('Draft not found');
    if (draft.status !== AiDraftStatus.READY) {
      throw new BadRequestException(`Draft is in ${draft.status}, cannot approve`);
    }
    await this._repo.updateDraft(draftId, organizationId, { status: AiDraftStatus.APPROVED });
    return this._repo.getDraft(draftId, organizationId);
  }

  async rejectDraft(draftId: string, organizationId: string) {
    await this._repo.updateDraft(draftId, organizationId, { status: AiDraftStatus.REJECTED });
    return { ok: true };
  }

  async getSpend(organizationId: string, sinceDays = 30) {
    const since = new Date(Date.now() - sinceDays * 24 * 60 * 60 * 1000);
    const sums = await this._repo.sumSpend(organizationId, since);
    return {
      sinceDays,
      costMicroUsd: sums?.costMicroUsd ?? 0,
      costUsd: sums?.costMicroUsd ? sums.costMicroUsd / 1_000_000 : 0,
      inputTokens: sums?.inputTokens ?? 0,
      outputTokens: sums?.outputTokens ?? 0,
    };
  }

  // ---- helpers ---------------------------------------------------------------

  private async _persistTrace(state: PipelineState, draftId: string) {
    for (const entry of state.trace) {
      try {
        await this._repo.logGeneration(
          state.organizationId,
          this._traceTypeToEnum(entry),
          entry.prompt,
          entry.result,
          draftId
        );
      } catch {
        // Never let logging failures crash a generation.
      }
    }
  }

  private _traceTypeToEnum(entry: PipelineTraceEntry): AiGenerationType {
    return entry.type as AiGenerationType;
  }
}
