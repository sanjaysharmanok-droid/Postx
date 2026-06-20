// SPDX-License-Identifier: AGPL-3.0-or-later
// Somedia — "New schedule" form. Two source modes:
//   - From an APPROVED AiDraft (paste-and-go)
//   - Manual caption (operator typed it themselves)
// One time picker. Multi-account picker. Three fan-out modes.
'use client';

import React, { useCallback, useMemo, useState } from 'react';
import Link from 'next/link';
import useSWR from 'swr';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { Button } from '@gitroom/react/form/button';
import { Input } from '@gitroom/react/form/input';
import { Textarea } from '@gitroom/react/form/textarea';
import { useToaster } from '@gitroom/react/toaster/toaster';

interface ApprovedDraft {
  id: string;
  topic: string;
  platforms: string[];
  caption: string | null;
  selectedHook: string | null;
  status: string;
  createdAt: string;
}

interface IntegrationLite {
  id: string;
  name: string;
  profile: string | null;
  providerIdentifier: string;
  picture: string | null;
  disabled: boolean;
  refreshNeeded: boolean;
}

type SourceMode = 'draft' | 'manual';
// Backend's anti-ban planner runs the spinner when caption is the BASE caption.
// "Broadcast" = same caption everywhere (we tell backend `noSpin=true` later).
// "Per-account" = operator edits each account's caption manually (Slice 4B+ enhancement).
// "AI-spun" = current default.
type FanOutMode = 'ai-spun' | 'broadcast' | 'per-account';

export const ScheduleNewPanel: React.FC = () => {
  const fetch = useFetch();
  const toast = useToaster();

  const [sourceMode, setSourceMode] = useState<SourceMode>('draft');
  const [fanOutMode, setFanOutMode] = useState<FanOutMode>('ai-spun');

  // From-draft inputs
  const [draftId, setDraftId] = useState<string>('');

  // Manual inputs
  const [manualCaption, setManualCaption] = useState<string>('');
  const [manualMediaUrls, setManualMediaUrls] = useState<string>(''); // comma-separated for v1

  // Common inputs
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [baseTimeIso, setBaseTimeIso] = useState<string>(() => {
    const d = new Date(Date.now() + 30 * 60 * 1000);
    // Format yyyy-MM-ddTHH:mm for <input type=datetime-local>
    const pad = (n: number) => `${n}`.padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  });

  const [submitting, setSubmitting] = useState(false);

  const fetcher = useCallback(
    async (url: string) => {
      const r = await fetch(url);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json();
    },
    [fetch]
  );

  // Approved drafts list — only ones with status=APPROVED. The /ai-engine/drafts
  // endpoint returns READY by default; we approve them then fetch via a query.
  // For Slice 4B v1, we list READY+APPROVED both: backend would need a query
  // param. To keep changes minimal we list all and filter client-side.
  const draftsSwr = useSWR<ApprovedDraft[]>('/ai-engine/drafts', fetcher);
  const approved = useMemo(
    () => (draftsSwr.data ?? []).filter((d) => d.status === 'APPROVED' || d.status === 'READY'),
    [draftsSwr.data]
  );
  const draft = approved.find((d) => d.id === draftId);

  const integrationsSwr = useSWR<{ integrations: IntegrationLite[] } | IntegrationLite[]>(
    '/integrations/list?for=schedule-new',
    fetcher
  );
  const integrations = useMemo<IntegrationLite[]>(() => {
    const data = integrationsSwr.data as any;
    return (data?.integrations ?? data ?? []).filter((i: IntegrationLite) => !i.disabled);
  }, [integrationsSwr.data]);

  // X cost summary — fetched only if at least one X account is selected.
  const hasXSelected = useMemo(() => {
    return Array.from(selected).some((id) => {
      const i = integrations.find((x) => x.id === id);
      return i && /^x$|^twitter$/i.test(i.providerIdentifier);
    });
  }, [selected, integrations]);

  const xSpendSwr = useSWR<{ capUsd: number | null; spentUsd: number; remainingUsd: number | null }>(
    hasXSelected ? '/x-cost/spend' : null,
    fetcher
  );

  // Live X cost estimate for the current caption.
  const captionForEstimate = sourceMode === 'draft' ? draft?.caption ?? '' : manualCaption;
  const xEstimateSwr = useSWR<{ type: string; costUsd: number; hint: string }>(
    hasXSelected && captionForEstimate ? ['/x-cost/estimate', captionForEstimate] : null,
    async ([url, caption]) => {
      const r = await fetch(url, { method: 'POST', body: JSON.stringify({ caption }) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json();
    }
  );

  const toggleAccount = (id: string) =>
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const submit = useCallback(async () => {
    if (selected.size === 0) {
      toast.show('Pick at least one account', 'warning');
      return;
    }
    setSubmitting(true);
    try {
      const baseTime = new Date(baseTimeIso).toISOString();
      const targets = Array.from(selected).map((integrationId) => ({ integrationId }));
      let resp: Response;

      if (sourceMode === 'draft') {
        if (!draftId) {
          toast.show('Pick a draft', 'warning');
          setSubmitting(false);
          return;
        }
        resp = await fetch(`/scheduling/from-draft/${draftId}`, {
          method: 'POST',
          body: JSON.stringify({ targets, baseTime }),
        });
      } else {
        if (!manualCaption.trim()) {
          toast.show('Caption required', 'warning');
          setSubmitting(false);
          return;
        }
        const mediaUrls = manualCaption
          ? manualMediaUrls.split(',').map((u) => u.trim()).filter(Boolean)
          : [];
        resp = await fetch('/scheduling/manual', {
          method: 'POST',
          body: JSON.stringify({ caption: manualCaption, mediaUrls, targets, baseTime }),
        });
      }

      const body = await resp.json();
      if (!resp.ok) {
        throw new Error(body?.message ?? `HTTP ${resp.status}`);
      }
      if (!body.ok) {
        const issues: string[] = body.blockingIssues ?? [];
        toast.show(`Plan blocked: ${issues.join(' · ')}`, 'warning');
        return;
      }
      const heldCount = (body.jobs ?? []).filter((j: any) => j.status === 'HELD').length;
      const pendingCount = (body.jobs ?? []).filter((j: any) => j.status === 'PENDING').length;
      toast.show(
        `Scheduled · ${pendingCount} pending, ${heldCount} held`,
        heldCount > 0 ? 'warning' : 'success'
      );
    } catch (e: any) {
      toast.show(`Schedule failed: ${e?.message ?? 'unknown'}`, 'warning');
    } finally {
      setSubmitting(false);
    }
  }, [sourceMode, draftId, manualCaption, manualMediaUrls, selected, baseTimeIso, fetch, toast]);

  return (
    <div className="flex flex-col gap-[20px] max-w-[920px]">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-[22px] font-bold">New schedule</h1>
          <p className="text-[13px] opacity-70">
            Send one post out to many accounts. The Anti-Ban Engine spins the caption per account, jitters
            the times, and gates by rate / volume / health. <Link href="/scheduling" className="underline">Back to schedule</Link>
          </p>
        </div>
      </div>

      {/* ---- 1. Source ----------------------------------------------------- */}
      <Section title="1. Source">
        <div className="flex gap-[8px] mb-[12px]">
          {(['draft', 'manual'] as const).map((m) => (
            <button
              key={m}
              onClick={() => setSourceMode(m)}
              className={`px-[12px] py-[6px] rounded-[6px] border text-[13px] ${
                sourceMode === m
                  ? 'bg-newButtonColor border-newButtonColor text-white'
                  : 'border-tableBorder opacity-70 hover:opacity-100'
              }`}
            >
              {m === 'draft' ? 'From approved draft' : 'Manual caption'}
            </button>
          ))}
        </div>

        {sourceMode === 'draft' && (
          <div>
            {!draftsSwr.data && <div className="text-[12px] opacity-60">Loading drafts…</div>}
            {approved.length === 0 && draftsSwr.data && (
              <div className="text-[12px] opacity-70">
                No approved drafts yet.{' '}
                <Link href="/ai-engine" className="underline">
                  Generate one
                </Link>
                .
              </div>
            )}
            {approved.length > 0 && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-[8px] max-h-[260px] overflow-auto">
                {approved.map((d) => (
                  <button
                    key={d.id}
                    onClick={() => setDraftId(d.id)}
                    className={`text-left p-[10px] rounded-[6px] border ${
                      draftId === d.id ? 'border-newButtonColor bg-sixth' : 'border-tableBorder hover:bg-boxHover/30'
                    }`}
                  >
                    <div className="text-[12px] opacity-60">{d.platforms.join(' · ')}</div>
                    <div className="text-[13px] font-bold">{d.topic}</div>
                    {d.caption && (
                      <div className="text-[12px] opacity-70 line-clamp-2 mt-[2px]">{d.caption}</div>
                    )}
                  </button>
                ))}
              </div>
            )}
            {draft?.caption && (
              <pre className="mt-[10px] whitespace-pre-wrap font-sans bg-newBgColorInner/40 p-[10px] rounded-[6px] text-[12px]">
                {draft.caption}
              </pre>
            )}
          </div>
        )}

        {sourceMode === 'manual' && (
          <div className="flex flex-col gap-[10px]">
            <div>
              <Textarea
                disableForm
                label="Caption"
                rows={6}
                placeholder="Write your post. Long enough that the content-rights gate doesn't block it (50+ chars original commentary)."
                value={manualCaption}
                onChange={(e: any) => setManualCaption(e?.target?.value ?? '')}
                name="manualCaption"
              />
            </div>
            <div>
              <Input
                disableForm
                label="Media URLs (comma-separated, optional)"
                placeholder="https://cdn.example.com/img1.jpg, https://cdn.example.com/img2.jpg"
                value={manualMediaUrls}
                onChange={(e: any) => setManualMediaUrls(e?.target?.value ?? '')}
                name="manualMediaUrls"
              />
            </div>
          </div>
        )}
      </Section>

      {/* ---- 2. Accounts --------------------------------------------------- */}
      <Section title={`2. Accounts (${selected.size} selected)`}>
        {!integrationsSwr.data && <div className="text-[12px] opacity-60">Loading accounts…</div>}
        {integrations.length === 0 && integrationsSwr.data && (
          <div className="text-[12px] opacity-70">
            No connected accounts yet. Go to <Link href="/launches" className="underline">Launches</Link> and click Connect.
          </div>
        )}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-[8px] max-h-[300px] overflow-auto">
          {integrations.map((i) => {
            const on = selected.has(i.id);
            return (
              <button
                key={i.id}
                onClick={() => toggleAccount(i.id)}
                className={`text-left p-[10px] rounded-[6px] border flex items-center gap-[10px] ${
                  on ? 'border-newButtonColor bg-sixth' : 'border-tableBorder hover:bg-boxHover/30'
                }`}
              >
                {i.picture ? (
                  <img src={i.picture} alt="" className="w-[28px] h-[28px] rounded-full" />
                ) : (
                  <div className="w-[28px] h-[28px] rounded-full bg-tableBorder" />
                )}
                <div className="min-w-0">
                  <div className="text-[12px] font-bold truncate">{i.profile ?? i.name}</div>
                  <div className="text-[11px] opacity-60 uppercase">{i.providerIdentifier}</div>
                </div>
                {i.refreshNeeded && (
                  <span className="ml-auto text-[10px] text-yellow-400">reconnect</span>
                )}
              </button>
            );
          })}
        </div>
      </Section>

      {/* ---- 3. Mode + time ----------------------------------------------- */}
      <Section title="3. Time + mode">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-[14px]">
          <div>
            <label className="text-[12px] opacity-80 block mb-[4px]">Base time</label>
            <input
              type="datetime-local"
              value={baseTimeIso}
              onChange={(e) => setBaseTimeIso(e.target.value)}
              className="w-full bg-newBgColorInner border border-tableBorder rounded-[6px] px-[10px] py-[8px] text-[13px]"
            />
            <div className="text-[11px] opacity-50 mt-[4px]">
              Per-account times will be jittered ±90 minutes around this.
            </div>
          </div>
          <div>
            <label className="text-[12px] opacity-80 block mb-[4px]">Fan-out mode</label>
            <div className="flex flex-col gap-[6px]">
              {(
                [
                  { id: 'ai-spun', label: 'AI-spun (default)', help: 'Each account gets a unique AI rewrite' },
                  { id: 'broadcast', label: 'Broadcast', help: 'Same caption everywhere — risky on >2 accounts' },
                  { id: 'per-account', label: 'Per-account (manual)', help: 'Edit each account before submitting (coming soon)' },
                ] as { id: FanOutMode; label: string; help: string }[]
              ).map((m) => (
                <button
                  key={m.id}
                  onClick={() => setFanOutMode(m.id)}
                  disabled={m.id === 'per-account'}
                  className={`text-left p-[8px] rounded-[6px] border text-[12px] disabled:opacity-50 ${
                    fanOutMode === m.id
                      ? 'border-newButtonColor bg-sixth'
                      : 'border-tableBorder hover:bg-boxHover/30'
                  }`}
                >
                  <div className="font-bold">{m.label}</div>
                  <div className="opacity-60">{m.help}</div>
                </button>
              ))}
            </div>
          </div>
        </div>
        {fanOutMode === 'broadcast' && selected.size > 2 && (
          <div className="mt-[10px] text-[12px] text-yellow-400">
            ⚠ Broadcast across {selected.size} accounts is high-risk for Meta CIB detection.
            Consider AI-spun unless these are clearly distinct brands.
          </div>
        )}
      </Section>

      {/* ---- X cost badge ------------------------------------------------- */}
      {hasXSelected && (
        <div className="border border-yellow-500/40 rounded-[8px] p-[14px] bg-yellow-500/5">
          <div className="text-[13px] font-bold mb-[6px]">X (Twitter) cost preview</div>
          {xEstimateSwr.data && (
            <div className="text-[13px] mb-[6px]">
              This caption is classified as{' '}
              <span className="font-mono font-bold">{xEstimateSwr.data.type}</span> →
              about <span className="font-bold">${xEstimateSwr.data.costUsd.toFixed(3)}</span> per X account.
              <div className="text-[11px] opacity-70 mt-[2px]">{xEstimateSwr.data.hint}</div>
            </div>
          )}
          {xSpendSwr.data && (
            <div className="text-[12px] opacity-80">
              Workspace this month: <strong>${xSpendSwr.data.spentUsd.toFixed(4)}</strong>
              {xSpendSwr.data.capUsd != null && (
                <>
                  {' '}of <strong>${xSpendSwr.data.capUsd.toFixed(2)} cap</strong> ·{' '}
                  ${xSpendSwr.data.remainingUsd?.toFixed(4)} remaining
                </>
              )}
              {xSpendSwr.data.capUsd == null && (
                <> · no cap set (<Link href="/x-cost" className="underline">configure</Link>)</>
              )}
            </div>
          )}
        </div>
      )}

      {/* ---- Submit -------------------------------------------------------- */}
      <div className="flex items-center justify-end gap-[8px]">
        <Link href="/scheduling" className="text-[13px] opacity-70 hover:opacity-100 px-[10px] py-[6px]">
          Cancel
        </Link>
        <Button onClick={submit} loading={submitting}>
          Schedule
        </Button>
      </div>
    </div>
  );
};

const Section: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <div className="border border-tableBorder rounded-[8px] p-[16px] bg-sixth/40">
    <div className="text-[13px] font-bold mb-[10px]">{title}</div>
    {children}
  </div>
);
