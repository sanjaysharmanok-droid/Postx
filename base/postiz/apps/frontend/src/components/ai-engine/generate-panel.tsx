// SPDX-License-Identifier: AGPL-3.0-or-later
// Somedia — Generate panel. Three-stage UX: topic → hooks → caption + QA.
'use client';

import React, { useCallback, useState } from 'react';
import Link from 'next/link';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { Button } from '@gitroom/react/form/button';
import { Input } from '@gitroom/react/form/input';
import { Textarea } from '@gitroom/react/form/textarea';
import { useToaster } from '@gitroom/react/toaster/toaster';

interface AiDraft {
  id: string;
  topic: string;
  platforms: string[];
  toneHint: string | null;
  idea: { theme: string; audience: string; keyPoints: string[] } | null;
  hooks: string[] | null;
  selectedHook: string | null;
  caption: string | null;
  qaReport: { ok: boolean; issues: string[] } | null;
  status: 'GENERATING' | 'READY' | 'APPROVED' | 'REJECTED' | 'FAILED';
  errorMessage: string | null;
  createdAt: string;
}

const PLATFORMS = [
  { id: 'instagram', label: 'Instagram' },
  { id: 'threads', label: 'Threads' },
  { id: 'x', label: 'X' },
  { id: 'facebook', label: 'Facebook' },
  { id: 'linkedin', label: 'LinkedIn' },
];

export const GeneratePanel: React.FC = () => {
  const fetch = useFetch();
  const toast = useToaster();

  const [topic, setTopic] = useState('');
  const [platforms, setPlatforms] = useState<string[]>(['instagram']);
  const [toneHint, setToneHint] = useState('');

  const [generating, setGenerating] = useState(false);
  const [finalizing, setFinalizing] = useState(false);
  const [draft, setDraft] = useState<AiDraft | null>(null);

  const togglePlatform = (id: string) =>
    setPlatforms((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));

  const startGenerate = useCallback(async () => {
    if (!topic.trim()) {
      toast.show('Topic is required', 'warning');
      return;
    }
    if (platforms.length === 0) {
      toast.show('Pick at least one platform', 'warning');
      return;
    }
    setGenerating(true);
    setDraft(null);
    try {
      const r = await fetch('/ai-engine/drafts', {
        method: 'POST',
        body: JSON.stringify({ topic, platforms, toneHint: toneHint || undefined }),
      });
      const body = await r.json();
      if (!r.ok) {
        throw new Error(body?.message ?? `HTTP ${r.status}`);
      }
      setDraft(body as AiDraft);
      toast.show('Generated 5 hook variants — pick your favourite', 'success');
    } catch (e: any) {
      toast.show(`Generate failed: ${e?.message ?? 'unknown'}`, 'warning');
    } finally {
      setGenerating(false);
    }
  }, [topic, platforms, toneHint, fetch, toast]);

  const finalize = useCallback(
    async (hook: string) => {
      if (!draft) return;
      setFinalizing(true);
      try {
        const r = await fetch(`/ai-engine/drafts/${draft.id}/finalize`, {
          method: 'POST',
          body: JSON.stringify({ selectedHook: hook }),
        });
        const body = await r.json();
        if (!r.ok) throw new Error(body?.message ?? `HTTP ${r.status}`);
        setDraft(body as AiDraft);
        toast.show('Caption ready', 'success');
      } catch (e: any) {
        toast.show(`Finalize failed: ${e?.message ?? 'unknown'}`, 'warning');
      } finally {
        setFinalizing(false);
      }
    },
    [draft, fetch, toast]
  );

  const approve = useCallback(async () => {
    if (!draft) return;
    try {
      await fetch(`/ai-engine/drafts/${draft.id}/approve`, { method: 'POST' });
      toast.show('Sent to approval queue', 'success');
      setDraft(null);
      setTopic('');
      setToneHint('');
    } catch (e: any) {
      toast.show(`Approve failed: ${e?.message ?? 'unknown'}`, 'warning');
    }
  }, [draft, fetch, toast]);

  const reject = useCallback(async () => {
    if (!draft) return;
    try {
      await fetch(`/ai-engine/drafts/${draft.id}`, { method: 'DELETE' });
      toast.show('Discarded', 'success');
      setDraft(null);
    } catch (e: any) {
      toast.show(`Reject failed: ${e?.message ?? 'unknown'}`, 'warning');
    }
  }, [draft, fetch, toast]);

  return (
    <div className="flex flex-col gap-[20px] max-w-[920px]">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-[22px] font-bold">AI Generate</h1>
          <p className="text-[13px] opacity-70">
            Type a topic, pick a hook, get a caption. The pipeline logs every call to your{' '}
            <Link href="/ai-engine/approvals" className="underline">
              approval queue
            </Link>
            .
          </p>
        </div>
      </div>

      {/* ---- Step 1: input ---------------------------------------------------- */}
      <div className="border border-tableBorder rounded-[8px] p-[16px] bg-sixth/40">
        <div className="flex flex-col gap-[12px]">
          <div>
            <Textarea
              disableForm
              label="Topic / brief"
              placeholder="e.g. How small daily habits compound into a transformed year"
              rows={3}
              value={topic}
              onChange={(e: any) => setTopic(e?.target?.value ?? '')}
              name="topic"
            />
          </div>

          <div>
            <label className="text-[12px] opacity-80 block mb-[6px]">Platforms</label>
            <div className="flex flex-wrap gap-[8px]">
              {PLATFORMS.map((p) => {
                const on = platforms.includes(p.id);
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => togglePlatform(p.id)}
                    className={`px-[12px] py-[6px] rounded-[6px] border text-[13px] ${
                      on
                        ? 'bg-newButtonColor border-newButtonColor text-white'
                        : 'border-tableBorder opacity-70 hover:opacity-100'
                    }`}
                  >
                    {p.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <Input
              disableForm
              label="Brand voice (optional)"
              placeholder="e.g. friendly, evidence-based, no jargon"
              value={toneHint}
              onChange={(e: any) => setToneHint(e?.target?.value ?? '')}
              name="toneHint"
            />
          </div>

          <div>
            <Button onClick={startGenerate} loading={generating} disabled={!!draft && draft.status === 'READY'}>
              ✨ Generate hooks
            </Button>
          </div>
        </div>
      </div>

      {/* ---- Step 2: hooks --------------------------------------------------- */}
      {draft?.idea && (
        <div className="border border-tableBorder rounded-[8px] p-[16px] bg-newBgColorInner/40">
          <div className="text-[12px] opacity-70 mb-[6px]">Idea</div>
          <div className="text-[14px] mb-[4px]">
            <strong>Theme:</strong> {draft.idea.theme}
          </div>
          <div className="text-[13px] opacity-80 mb-[2px]">
            <strong>Audience:</strong> {draft.idea.audience}
          </div>
          <div className="text-[13px] opacity-80">
            <strong>Key points:</strong> {draft.idea.keyPoints?.join(' · ')}
          </div>
        </div>
      )}

      {draft?.hooks && draft?.status === 'GENERATING' && !draft.caption && (
        <div className="border border-tableBorder rounded-[8px] p-[16px] bg-sixth/40">
          <div className="text-[14px] font-bold mb-[10px]">Pick a hook</div>
          <div className="flex flex-col gap-[8px]">
            {draft.hooks.map((h, i) => (
              <button
                key={i}
                onClick={() => finalize(h)}
                disabled={finalizing}
                className="text-left px-[12px] py-[10px] rounded-[6px] border border-tableBorder hover:bg-boxHover transition-colors disabled:opacity-50"
              >
                <span className="opacity-50 mr-[8px]">{i + 1}.</span>
                {h}
              </button>
            ))}
          </div>
          {finalizing && <div className="text-[12px] opacity-60 mt-[8px]">Generating caption...</div>}
        </div>
      )}

      {/* ---- Step 3: caption + QA ------------------------------------------- */}
      {draft?.caption && (
        <div className="border border-tableBorder rounded-[8px] p-[16px] bg-sixth/40">
          <div className="flex items-start justify-between mb-[10px]">
            <div className="text-[14px] font-bold">Caption</div>
            {draft.qaReport && (
              <span
                className={`text-[11px] px-[8px] py-[2px] rounded-full text-white ${
                  draft.qaReport.ok ? 'bg-green-500/80' : 'bg-red-500/80'
                }`}
              >
                {draft.qaReport.ok ? 'QA passed' : 'QA flagged'}
              </span>
            )}
          </div>
          <pre className="whitespace-pre-wrap text-[14px] font-sans">{draft.caption}</pre>
          {draft.qaReport && !draft.qaReport.ok && draft.qaReport.issues?.length > 0 && (
            <div className="mt-[10px] text-[12px] text-red-400">
              <strong>Issues:</strong> {draft.qaReport.issues.join('; ')}
            </div>
          )}
          <div className="flex gap-[8px] mt-[14px]">
            <Button onClick={approve}>Send to approval queue</Button>
            <Button onClick={reject} secondary>
              Discard
            </Button>
          </div>
        </div>
      )}

      {draft?.status === 'FAILED' && (
        <div className="border border-red-500/50 rounded-[8px] p-[14px] bg-red-500/10 text-[13px]">
          <strong>Failed:</strong> {draft.errorMessage ?? 'unknown'}
          <div className="text-[11px] opacity-70 mt-[4px]">
            Tip: open Settings → Integrations → OpenRouter or Ollama and verify Test connection passes, then try again.
          </div>
        </div>
      )}
    </div>
  );
};
