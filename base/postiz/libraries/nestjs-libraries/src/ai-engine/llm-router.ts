// SPDX-License-Identifier: AGPL-3.0-or-later
// Somedia — Provider-agnostic LLM caller for the AI Content Engine.
//
// Spec D3 says: "cost-aware routing — small model for small tasks". We define
// three tiers (small/medium/large) per-provider, then each agent (idea, hook,
// caption, qa) declares which tier it needs and the router picks the cheapest
// available provider/model combo.
//
// Provider preference order at runtime:
//   1. OpenRouter    (if OPENROUTER_API_KEY is set in AppConfig)
//   2. Ollama        (if OLLAMA_URL is set — free, self-host)
//   3. OpenAI direct (if OPENAI_API_KEY is set — fallback)
//
// Returns the model output + per-call cost (micro-USD), so the caller can log
// to AiGeneration.

import { AppConfigScope } from '@prisma/client';
import { AppConfigService } from '@gitroom/nestjs-libraries/app-config/app-config.service';

export type LlmTier = 'small' | 'medium' | 'large';
export type LlmProviderId = 'openrouter' | 'ollama' | 'openai';

export interface LlmCallOptions {
  /** Caller's plain-text prompt. */
  prompt: string;
  /** System / role guidance — optional. */
  system?: string;
  tier: LlmTier;
  /** Workspace context — used to resolve per-org BYOK keys (Phase 6+). */
  organizationId: string;
  /** Output cap. */
  maxTokens?: number;
  /** Sampling — keep low for QA, higher for ideation. */
  temperature?: number;
  /** Optional callback for streaming output (token-by-token). */
  onToken?: (chunk: string) => void;
}

export interface LlmCallResult {
  provider: LlmProviderId;
  model: string;
  tier: LlmTier;
  output: string;
  inputTokens?: number;
  outputTokens?: number;
  costMicroUsd?: number;
  durationMs: number;
}

// ---- Model tiers per provider --------------------------------------------------------------
// These are sane defaults; we can override per workspace later via AppConfig keys
// like `LLM_SMALL_MODEL`, `LLM_MEDIUM_MODEL`, `LLM_LARGE_MODEL`.
const DEFAULT_MODELS: Record<LlmProviderId, Record<LlmTier, string>> = {
  openrouter: {
    small:  'anthropic/claude-3.5-haiku',
    medium: 'anthropic/claude-sonnet-4',
    large:  'anthropic/claude-opus-4',
  },
  ollama: {
    small:  'llama3.2:3b',
    medium: 'llama3.1:8b',
    large:  'llama3.1:70b',
  },
  openai: {
    small:  'gpt-4o-mini',
    medium: 'gpt-4o',
    large:  'gpt-4o',
  },
};

// Approximate prices (micro-USD per 1k tokens) for cost estimation.
// Refreshed periodically; OpenRouter publishes exact numbers per call.
const PRICE_HINTS_MICRO_USD_PER_K: Record<LlmProviderId, Record<LlmTier, { in: number; out: number }>> = {
  openrouter: {
    small:  { in:  800, out: 4000 },
    medium: { in: 3000, out: 15000 },
    large:  { in: 15000, out: 75000 },
  },
  ollama: {
    small:  { in: 0, out: 0 },
    medium: { in: 0, out: 0 },
    large:  { in: 0, out: 0 },
  },
  openai: {
    small:  { in:  150, out:  600 },
    medium: { in: 2500, out: 10000 },
    large:  { in: 2500, out: 10000 },
  },
};

// ---- Router --------------------------------------------------------------------------------

export class LlmRouter {
  constructor(private readonly _config: AppConfigService) {}

  /** Resolve which provider to use for this org. Org-scoped BYOK first, then GLOBAL. */
  async pickProvider(organizationId: string): Promise<{ id: LlmProviderId; key?: string; baseUrl?: string }> {
    const lookup = (k: string) =>
      this._config.tryGetConfig(k, { scope: AppConfigScope.ORGANIZATION, organizationId });

    const or = await lookup('OPENROUTER_API_KEY');
    if (or) return { id: 'openrouter', key: or };

    const ollama = await lookup('OLLAMA_URL');
    if (ollama) return { id: 'ollama', baseUrl: ollama };

    const oa = await lookup('OPENAI_API_KEY');
    if (oa) return { id: 'openai', key: oa };

    throw new Error(
      'No LLM provider configured. Set OPENROUTER_API_KEY, OLLAMA_URL, or OPENAI_API_KEY in Settings → Integrations.'
    );
  }

  async call(opts: LlmCallOptions): Promise<LlmCallResult> {
    const startedAt = Date.now();
    const provider = await this.pickProvider(opts.organizationId);
    const model = DEFAULT_MODELS[provider.id][opts.tier];

    if (provider.id === 'openrouter') {
      return await this._callOpenRouter(opts, provider.key!, model, startedAt);
    } else if (provider.id === 'ollama') {
      return await this._callOllama(opts, provider.baseUrl!, model, startedAt);
    } else {
      return await this._callOpenAI(opts, provider.key!, model, startedAt);
    }
  }

  private async _callOpenRouter(
    opts: LlmCallOptions,
    apiKey: string,
    model: string,
    startedAt: number
  ): Promise<LlmCallResult> {
    const messages = [
      ...(opts.system ? [{ role: 'system', content: opts.system }] : []),
      { role: 'user', content: opts.prompt },
    ];
    const r = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        'HTTP-Referer': 'https://somedia.local',
        'X-Title': 'Somedia AI Engine',
      },
      body: JSON.stringify({
        model,
        messages,
        max_tokens: opts.maxTokens ?? 800,
        temperature: opts.temperature ?? 0.7,
        // Streaming is wired separately for SSE; the synchronous path returns the full payload.
      }),
    });
    if (!r.ok) {
      const txt = await r.text();
      throw new Error(`OpenRouter ${r.status}: ${txt.slice(0, 240)}`);
    }
    const body: any = await r.json();
    const output = body?.choices?.[0]?.message?.content ?? '';
    const usage = body?.usage ?? {};
    const cost = body?.usage?.total_cost; // OpenRouter sometimes returns this in dollars

    return {
      provider: 'openrouter',
      model,
      tier: opts.tier,
      output,
      inputTokens: usage.prompt_tokens,
      outputTokens: usage.completion_tokens,
      costMicroUsd:
        typeof cost === 'number'
          ? Math.round(cost * 1_000_000)
          : estimateCost('openrouter', opts.tier, usage.prompt_tokens, usage.completion_tokens),
      durationMs: Date.now() - startedAt,
    };
  }

  private async _callOllama(
    opts: LlmCallOptions,
    baseUrl: string,
    model: string,
    startedAt: number
  ): Promise<LlmCallResult> {
    const r = await fetch(`${baseUrl.replace(/\/$/, '')}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        messages: [
          ...(opts.system ? [{ role: 'system', content: opts.system }] : []),
          { role: 'user', content: opts.prompt },
        ],
        stream: false,
        options: { temperature: opts.temperature ?? 0.7, num_predict: opts.maxTokens ?? 800 },
      }),
    });
    if (!r.ok) {
      const txt = await r.text();
      throw new Error(`Ollama ${r.status}: ${txt.slice(0, 240)}`);
    }
    const body: any = await r.json();
    const output = body?.message?.content ?? '';
    return {
      provider: 'ollama',
      model,
      tier: opts.tier,
      output,
      inputTokens: body?.prompt_eval_count,
      outputTokens: body?.eval_count,
      costMicroUsd: 0, // self-hosted = free
      durationMs: Date.now() - startedAt,
    };
  }

  private async _callOpenAI(
    opts: LlmCallOptions,
    apiKey: string,
    model: string,
    startedAt: number
  ): Promise<LlmCallResult> {
    const r = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        messages: [
          ...(opts.system ? [{ role: 'system', content: opts.system }] : []),
          { role: 'user', content: opts.prompt },
        ],
        max_tokens: opts.maxTokens ?? 800,
        temperature: opts.temperature ?? 0.7,
      }),
    });
    if (!r.ok) {
      const txt = await r.text();
      throw new Error(`OpenAI ${r.status}: ${txt.slice(0, 240)}`);
    }
    const body: any = await r.json();
    const output = body?.choices?.[0]?.message?.content ?? '';
    const usage = body?.usage ?? {};
    return {
      provider: 'openai',
      model,
      tier: opts.tier,
      output,
      inputTokens: usage.prompt_tokens,
      outputTokens: usage.completion_tokens,
      costMicroUsd: estimateCost('openai', opts.tier, usage.prompt_tokens, usage.completion_tokens),
      durationMs: Date.now() - startedAt,
    };
  }
}

function estimateCost(p: LlmProviderId, tier: LlmTier, inT?: number, outT?: number) {
  if (inT == null || outT == null) return undefined;
  const rates = PRICE_HINTS_MICRO_USD_PER_K[p][tier];
  return Math.round((inT / 1000) * rates.in + (outT / 1000) * rates.out);
}
