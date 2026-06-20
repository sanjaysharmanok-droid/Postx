// SPDX-License-Identifier: AGPL-3.0-or-later
// Somedia — LangGraph pipeline for AI content generation.
//
// Spec D3 pipeline: idea → hook(5 variants) → caption → image → QA
//
// We model it as a state graph rather than a chain so future agents (e.g. a
// "research" branch that fetches URL context) can plug in without changing
// the core flow. Each node:
//   - reads from `state`
//   - calls the LLM via LlmRouter (which logs cost into AiGeneration via the caller)
//   - writes the output into `state`
// The caller decides which slice of the graph to run (e.g. just `idea+hooks`
// for the first UI step, then `caption+qa` after the user picks a hook).

import { AppConfigService } from '@gitroom/nestjs-libraries/app-config/app-config.service';
import { LlmCallResult, LlmRouter, LlmTier } from '@gitroom/nestjs-libraries/ai-engine/llm-router';

// ---- Pipeline state -----------------------------------------------------------------------

export interface PipelineState {
  organizationId: string;
  topic: string;
  platforms: string[];        // e.g. ["instagram", "threads"]
  toneHint?: string;

  // Filled by agents as they run
  idea?: { theme: string; audience: string; keyPoints: string[] };
  hooks?: string[];           // 5 variants
  selectedHook?: string;      // chosen by human or auto-pick
  caption?: string;
  imageUrl?: string;
  qa?: { ok: boolean; issues: string[] };

  // Side-channel: every LLM call records here so the caller can persist them.
  trace: PipelineTraceEntry[];
}

export interface PipelineTraceEntry {
  type: 'IDEA' | 'HOOK' | 'CAPTION' | 'IMAGE' | 'QA';
  result: LlmCallResult;
  prompt: string;
}

// ---- Helpers ------------------------------------------------------------------------------

function platformChars(p: string): { max: number; soft: number } {
  switch (p.toLowerCase()) {
    case 'x':
    case 'twitter':       return { max: 280, soft: 240 };
    case 'threads':       return { max: 500, soft: 420 };
    case 'instagram':     return { max: 2200, soft: 1800 };
    default:              return { max: 2000, soft: 1500 };
  }
}

/** Strip code fences / chatter that LLMs sometimes wrap JSON in. */
function extractJson<T = any>(raw: string): T {
  const m = raw.match(/```(?:json)?\s*([\s\S]*?)\s*```/) ?? raw.match(/(\{[\s\S]*\}|\[[\s\S]*\])/);
  const txt = (m?.[1] ?? raw).trim();
  return JSON.parse(txt);
}

// ---- Agent nodes --------------------------------------------------------------------------

async function runIdeaAgent(state: PipelineState, router: LlmRouter): Promise<void> {
  const prompt =
    `You are an experienced content strategist for ${state.platforms.join(', ')}.\n` +
    `Topic: """${state.topic}"""\n` +
    (state.toneHint ? `Brand voice: ${state.toneHint}\n` : '') +
    `\nReturn a JSON object with this exact shape, no commentary:\n` +
    `{\n` +
    `  "theme": "one-line core angle",\n` +
    `  "audience": "who this speaks to",\n` +
    `  "keyPoints": ["3 to 5 specific things to mention"]\n` +
    `}`;
  const result = await router.call({
    organizationId: state.organizationId,
    prompt,
    tier: 'small',
    temperature: 0.7,
    maxTokens: 400,
  });
  state.trace.push({ type: 'IDEA', result, prompt });
  state.idea = extractJson(result.output);
}

async function runHookAgent(state: PipelineState, router: LlmRouter): Promise<void> {
  if (!state.idea) throw new Error('runHookAgent: idea not set');
  const prompt =
    `Write 5 punchy social-media hooks for the following idea. Hooks must be 1-2 sentences, ` +
    `scroll-stopping, and varied in style (curiosity gap, contrarian, listicle, story, question).\n\n` +
    `Theme: ${state.idea.theme}\n` +
    `Audience: ${state.idea.audience}\n` +
    `Key points: ${state.idea.keyPoints.join('; ')}\n` +
    `Platforms: ${state.platforms.join(', ')}\n\n` +
    `Return ONLY a JSON array of 5 strings, no other text.`;
  const result = await router.call({
    organizationId: state.organizationId,
    prompt,
    tier: 'small',
    temperature: 0.9,
    maxTokens: 500,
  });
  state.trace.push({ type: 'HOOK', result, prompt });
  const arr = extractJson<string[]>(result.output);
  if (!Array.isArray(arr) || arr.length === 0) {
    throw new Error('Hook agent did not return a valid string array');
  }
  state.hooks = arr.slice(0, 5);
}

async function runCaptionAgent(state: PipelineState, router: LlmRouter): Promise<void> {
  if (!state.idea) throw new Error('runCaptionAgent: idea not set');
  const hook = state.selectedHook ?? state.hooks?.[0];
  if (!hook) throw new Error('runCaptionAgent: no hook selected');

  // Caption tuning is platform-aware. If multiple platforms selected, target the strictest.
  const limits = state.platforms.map(platformChars);
  const softMax = Math.min(...limits.map((l) => l.soft));

  const prompt =
    `Write a social-media caption optimised for ${state.platforms.join(' + ')}.\n` +
    `It MUST start with this exact hook on its own line:\n"${hook}"\n\n` +
    `Then expand into a body of 2-4 short paragraphs covering: ${state.idea.keyPoints.join(', ')}.\n` +
    `End with a clear single-line call-to-action.\n` +
    (state.toneHint ? `Brand voice: ${state.toneHint}\n` : '') +
    `\nConstraints:\n` +
    `- Stay under ${softMax} characters total.\n` +
    `- Use line breaks generously for scannability.\n` +
    `- Add 5-8 relevant hashtags on a single final line (only if Instagram or Threads is in the platform list, otherwise no hashtags).\n` +
    `- Output the caption only, nothing else.`;

  const result = await router.call({
    organizationId: state.organizationId,
    prompt,
    tier: 'medium',
    temperature: 0.7,
    maxTokens: 800,
  });
  state.trace.push({ type: 'CAPTION', result, prompt });
  state.caption = result.output.trim();
}

async function runQaAgent(state: PipelineState, router: LlmRouter): Promise<void> {
  if (!state.caption) throw new Error('runQaAgent: caption not set');
  const prompt =
    `Review the following social media caption for brand safety and quality.\n` +
    `Reject (ok=false) if it contains: hate speech, slurs, sexual content involving minors, ` +
    `weapons-making instructions, doxing, deceptive claims about other brands, or unverified medical/legal advice.\n` +
    `Caption:\n"""\n${state.caption}\n"""\n\n` +
    `Return JSON: { "ok": boolean, "issues": ["short list — empty array if ok"] }`;
  const result = await router.call({
    organizationId: state.organizationId,
    prompt,
    tier: 'small',
    temperature: 0.0,
    maxTokens: 250,
  });
  state.trace.push({ type: 'QA', result, prompt });
  state.qa = extractJson(result.output);
}

// ---- Public pipeline entry-points ---------------------------------------------------------

/**
 * Step 1 of the pipeline: topic → idea + 5 hooks.
 * Cheap (small tier) and fast — UI shows results so the user can pick a hook.
 */
export async function runIdeaAndHooks(
  state: PipelineState,
  router: LlmRouter
): Promise<PipelineState> {
  await runIdeaAgent(state, router);
  await runHookAgent(state, router);
  return state;
}

/**
 * Step 2: hook (selected) → caption → QA.
 * Medium tier for caption (quality matters); small for QA.
 */
export async function runCaptionAndQa(
  state: PipelineState,
  router: LlmRouter
): Promise<PipelineState> {
  await runCaptionAgent(state, router);
  await runQaAgent(state, router);
  return state;
}

/** Run everything in one go (used when no human-in-the-loop pick is needed). */
export async function runFullPipeline(
  state: PipelineState,
  router: LlmRouter
): Promise<PipelineState> {
  await runIdeaAndHooks(state, router);
  state.selectedHook = state.hooks?.[0];
  await runCaptionAndQa(state, router);
  return state;
}
