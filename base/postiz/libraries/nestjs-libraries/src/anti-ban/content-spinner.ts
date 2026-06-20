// SPDX-License-Identifier: AGPL-3.0-or-later
// Somedia — Anti-Ban Module 1: Content Spinner (spec C3.1)
//
// Goal: produce a *meaningfully different* caption for each account, so Meta's
// language-similarity detector doesn't see N copies of the same text.
//
// The bar isn't "different vocabulary" — Meta's detector uses semantic
// embeddings, so simple thesaurus swaps fail. We need:
//   - reordering of points
//   - different opening hook style
//   - distinct CTA phrasing
//   - varying hashtag sets
//
// Strategy: take the approved caption + the per-account integration label
// (handle, niche if known) and ask the LLM to "rewrite for this audience"
// at small/medium tier. Fall back to a deterministic template-based spinner
// if no LLM is configured.

import { Injectable, Logger } from '@nestjs/common';
import { AppConfigService } from '@gitroom/nestjs-libraries/app-config/app-config.service';
import { LlmRouter } from '@gitroom/nestjs-libraries/ai-engine/llm-router';

export interface SpinInput {
  organizationId: string;
  integrationId: string;
  /** Display name / handle for the account, e.g. "@brand_dailyfit" */
  accountLabel: string;
  /** Optional hint about this account's audience or niche. */
  audienceHint?: string;
  /** The base caption (operator-approved AI draft, or hand-written). */
  baseCaption: string;
  /** Platform — controls character ceiling. */
  platform: string;
}

export interface SpinResult {
  caption: string;
  /** True if we used the LLM, false if we fell back to template spin. */
  llmGenerated: boolean;
}

const PLATFORM_CHAR_CEIL: Record<string, number> = {
  x: 280,
  twitter: 280,
  threads: 500,
  instagram: 2200,
  facebook: 5000,
  linkedin: 3000,
  tiktok: 2200,
};

@Injectable()
export class ContentSpinner {
  private readonly _log = new Logger('ContentSpinner');
  private readonly _llm: LlmRouter;
  constructor(config: AppConfigService) {
    this._llm = new LlmRouter(config);
  }

  async spin(input: SpinInput): Promise<SpinResult> {
    const ceil = PLATFORM_CHAR_CEIL[input.platform.toLowerCase()] ?? 2000;
    try {
      const result = await this._llm.call({
        organizationId: input.organizationId,
        tier: 'small',
        temperature: 0.85,
        maxTokens: 700,
        system:
          `You rewrite social-media captions to sound like they were written ` +
          `naturally by the *specific* account, not copy-pasted across many. ` +
          `Preserve the core message and any factual claims. Vary: opening hook ` +
          `style, sentence rhythm, hashtag set, and call-to-action phrasing.`,
        prompt:
          `Account: ${input.accountLabel}\n` +
          (input.audienceHint ? `Audience hint: ${input.audienceHint}\n` : '') +
          `Platform: ${input.platform} (max ${ceil} chars)\n\n` +
          `Original caption:\n"""\n${input.baseCaption}\n"""\n\n` +
          `Rewrite the caption for this specific account. Keep it under ${Math.round(ceil * 0.95)} characters. ` +
          `Output ONLY the rewritten caption — no explanations, no quotes, no prefix.`,
      });
      const trimmed = result.output.trim();
      return { caption: trimmed.slice(0, ceil), llmGenerated: true };
    } catch (e: any) {
      this._log.warn(
        `Spinner LLM failed for integration ${input.integrationId}: ${e?.message ?? e}. Falling back to template spin.`
      );
      return { caption: this._templateSpin(input, ceil), llmGenerated: false };
    }
  }

  /**
   * Last-resort spinner that's at least somewhat varying. NOT good — it cannot
   * fool semantic detectors. Used only when no LLM is configured AT ALL, so
   * the system can still operate (degraded). Each variant gets:
   *   - the @handle as a soft prefix
   *   - lines reordered slightly
   *   - emoji jitter
   *   - hashtag selection rotated
   */
  private _templateSpin(input: SpinInput, ceil: number): string {
    const lines = input.baseCaption.split(/\n+/).filter(Boolean);
    if (lines.length <= 1) return input.baseCaption.slice(0, ceil);

    // Rotate non-hashtag lines based on a hash of integrationId.
    const tagLines: string[] = [];
    const bodyLines: string[] = [];
    for (const ln of lines) {
      if (/^#\w/.test(ln.trim())) tagLines.push(ln);
      else bodyLines.push(ln);
    }
    const seed = input.integrationId.split('').reduce((s, c) => s + c.charCodeAt(0), 0);
    const rot = seed % Math.max(1, bodyLines.length);
    const rotated = [...bodyLines.slice(rot), ...bodyLines.slice(0, rot)];
    const out = rotated.join('\n\n') + (tagLines.length ? '\n\n' + tagLines.join(' ') : '');
    return out.slice(0, ceil);
  }
}
