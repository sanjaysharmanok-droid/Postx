// SPDX-License-Identifier: AGPL-3.0-or-later
'use client';

import React, { useCallback } from 'react';
import Link from 'next/link';
import useSWR from 'swr';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { Button } from '@gitroom/react/form/button';
import { useToaster } from '@gitroom/react/toaster/toaster';

interface AiDraft {
  id: string;
  topic: string;
  platforms: string[];
  caption: string | null;
  selectedHook: string | null;
  qaReport: { ok: boolean; issues: string[] } | null;
  status: string;
  createdAt: string;
}

export const ApprovalQueuePanel: React.FC = () => {
  const fetch = useFetch();
  const toast = useToaster();

  const fetcher = useCallback(
    async (url: string) => {
      const r = await fetch(url);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json();
    },
    [fetch]
  );

  const { data, error, mutate, isLoading } = useSWR<AiDraft[]>('/ai-engine/drafts', fetcher);
  const spendSwr = useSWR<{ sinceDays: number; costUsd: number; inputTokens: number; outputTokens: number }>(
    '/ai-engine/spend',
    fetcher
  );

  const approve = useCallback(
    async (id: string) => {
      try {
        await fetch(`/ai-engine/drafts/${id}/approve`, { method: 'POST' });
        toast.show('Approved', 'success');
        mutate();
      } catch (e: any) {
        toast.show(`Approve failed: ${e?.message ?? 'unknown'}`, 'warning');
      }
    },
    [fetch, mutate, toast]
  );

  const reject = useCallback(
    async (id: string) => {
      try {
        await fetch(`/ai-engine/drafts/${id}`, { method: 'DELETE' });
        toast.show('Rejected', 'success');
        mutate();
      } catch (e: any) {
        toast.show(`Reject failed: ${e?.message ?? 'unknown'}`, 'warning');
      }
    },
    [fetch, mutate, toast]
  );

  return (
    <div className="flex flex-col gap-[16px] max-w-[920px]">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-[22px] font-bold">Approval Queue</h1>
          <p className="text-[13px] opacity-70">
            Review AI-generated drafts before they enter scheduling. Open{' '}
            <Link href="/ai-engine" className="underline">
              AI Generate
            </Link>{' '}
            to create new ones.
          </p>
        </div>
        {spendSwr.data && (
          <div className="text-[12px] opacity-70 text-right">
            <div>30-day spend</div>
            <div className="text-[16px] font-bold opacity-100">
              ${spendSwr.data.costUsd.toFixed(4)}
            </div>
            <div>
              {spendSwr.data.inputTokens.toLocaleString()} in / {spendSwr.data.outputTokens.toLocaleString()} out
            </div>
          </div>
        )}
      </div>

      {error && <div className="text-red-400 text-[13px]">Failed to load: {error.toString()}</div>}
      {isLoading && <div className="opacity-70 text-[13px]">Loading…</div>}
      {!isLoading && data?.length === 0 && (
        <div className="border border-tableBorder rounded-[8px] p-[24px] text-center opacity-70 text-[13px]">
          No drafts waiting for review. Generate one from the AI Generate page.
        </div>
      )}

      {data?.map((d) => (
        <div key={d.id} className="border border-tableBorder rounded-[8px] p-[16px] bg-sixth/40">
          <div className="flex items-start justify-between mb-[8px]">
            <div>
              <div className="text-[12px] opacity-60">
                {new Date(d.createdAt).toLocaleString()} · {d.platforms.join(', ')}
              </div>
              <div className="text-[14px] font-bold mt-[2px]">{d.topic}</div>
            </div>
            {d.qaReport && (
              <span
                className={`text-[11px] px-[8px] py-[2px] rounded-full text-white ${
                  d.qaReport.ok ? 'bg-green-500/80' : 'bg-red-500/80'
                }`}
              >
                {d.qaReport.ok ? 'QA passed' : 'QA flagged'}
              </span>
            )}
          </div>

          {d.selectedHook && (
            <div className="text-[13px] opacity-80 mb-[8px]">
              <strong>Hook:</strong> {d.selectedHook}
            </div>
          )}

          {d.caption && (
            <pre className="whitespace-pre-wrap text-[13px] font-sans bg-newBgColorInner/40 p-[10px] rounded-[6px]">
              {d.caption}
            </pre>
          )}

          {d.qaReport && !d.qaReport.ok && d.qaReport.issues?.length > 0 && (
            <div className="mt-[8px] text-[12px] text-red-400">
              Issues: {d.qaReport.issues.join('; ')}
            </div>
          )}

          <div className="flex gap-[8px] mt-[12px]">
            <Button onClick={() => approve(d.id)}>Approve</Button>
            <Button onClick={() => reject(d.id)} secondary>
              Reject
            </Button>
          </div>
        </div>
      ))}
    </div>
  );
};
