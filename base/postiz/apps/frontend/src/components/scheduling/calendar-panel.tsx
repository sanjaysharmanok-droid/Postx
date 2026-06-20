// SPDX-License-Identifier: AGPL-3.0-or-later
// Somedia — Scheduled-jobs list, grouped by day. Each row shows the account,
// platform, status, and the caption preview. Status chip colour reflects
// the anti-ban gate / publish outcome.
'use client';

import React, { useCallback, useMemo, useState } from 'react';
import Link from 'next/link';
import useSWR from 'swr';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { Button } from '@gitroom/react/form/button';
import { useToaster } from '@gitroom/react/toaster/toaster';

interface ScheduledJob {
  id: string;
  organizationId: string;
  draftId: string | null;
  integrationId: string;
  caption: string;
  mediaUrls: string[];
  hook: string | null;
  scheduledAt: string;
  jitterOffsetMs: number;
  status: 'PENDING' | 'RUNNING' | 'PUBLISHED' | 'FAILED' | 'CANCELLED' | 'HELD';
  externalPostId: string | null;
  errorMessage: string | null;
  holdReason: string | null;
  attempts: number;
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

const STATUS_COLOUR: Record<ScheduledJob['status'], string> = {
  PENDING: 'bg-blue-500/70',
  RUNNING: 'bg-purple-500/70',
  PUBLISHED: 'bg-green-500/80',
  FAILED: 'bg-red-500/80',
  CANCELLED: 'bg-gray-500/60',
  HELD: 'bg-yellow-500/80',
};

function fmtTime(iso: string) {
  return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}
function dayKey(iso: string) {
  const d = new Date(iso);
  return d.toLocaleDateString([], { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
}

export const ScheduleCalendarPanel: React.FC = () => {
  const fetch = useFetch();
  const toast = useToaster();
  const [filter, setFilter] = useState<'all' | 'upcoming' | 'held' | 'failed'>('upcoming');

  const fetcher = useCallback(
    async (url: string) => {
      const r = await fetch(url);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json();
    },
    [fetch]
  );

  // Pull jobs (next 30 days by default).
  const from = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
  const to = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
  const jobsSwr = useSWR<ScheduledJob[]>(
    `/scheduling/jobs?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&limit=500`,
    fetcher,
    { refreshInterval: 30000 }     // auto-refresh every 30s while page open
  );
  // Pull integrations so we can show account labels + platform.
  const integrationsSwr = useSWR<IntegrationLite[]>('/integrations/list?for=calendar', fetcher);

  const integrationById = useMemo(() => {
    const m = new Map<string, IntegrationLite>();
    // /integrations/list returns { integrations: [...] } in Postiz
    const arr = (integrationsSwr.data as any)?.integrations ?? integrationsSwr.data ?? [];
    for (const i of arr) m.set(i.id, i);
    return m;
  }, [integrationsSwr.data]);

  const filteredJobs = useMemo(() => {
    if (!jobsSwr.data) return [];
    const now = Date.now();
    return jobsSwr.data.filter((j) => {
      if (filter === 'all') return true;
      if (filter === 'held') return j.status === 'HELD';
      if (filter === 'failed') return j.status === 'FAILED';
      // upcoming: not yet published, scheduledAt in future, not cancelled
      return (
        new Date(j.scheduledAt).getTime() > now - 60 * 60 * 1000 &&
        j.status !== 'CANCELLED' &&
        j.status !== 'PUBLISHED'
      );
    });
  }, [jobsSwr.data, filter]);

  const grouped = useMemo(() => {
    const m = new Map<string, ScheduledJob[]>();
    for (const j of filteredJobs) {
      const k = dayKey(j.scheduledAt);
      const arr = m.get(k) ?? [];
      arr.push(j);
      m.set(k, arr);
    }
    // Sort each day's jobs by scheduledAt
    for (const arr of m.values()) {
      arr.sort((a, b) => new Date(a.scheduledAt).getTime() - new Date(b.scheduledAt).getTime());
    }
    return Array.from(m.entries());
  }, [filteredJobs]);

  const cancel = useCallback(
    async (id: string) => {
      try {
        await fetch(`/scheduling/jobs/${id}`, { method: 'DELETE' });
        toast.show('Cancelled', 'success');
        jobsSwr.mutate();
      } catch (e: any) {
        toast.show(`Cancel failed: ${e?.message ?? 'unknown'}`, 'warning');
      }
    },
    [fetch, jobsSwr, toast]
  );

  return (
    <div className="flex flex-col gap-[16px] max-w-[1100px]">
      <div className="flex items-center justify-between flex-wrap gap-[12px]">
        <div>
          <h1 className="text-[22px] font-bold">Schedule</h1>
          <p className="text-[13px] opacity-70">
            Multi-account fan-out with anti-ban variation. Open{' '}
            <Link href="/ai-engine/approvals" className="underline">
              the approval queue
            </Link>{' '}
            to send approved drafts here.
          </p>
        </div>
        <div className="flex items-center gap-[8px] text-[13px]">
          {(['upcoming', 'held', 'failed', 'all'] as const).map((f) => (
            <button
              key={f}
              onClick={() => setFilter(f)}
              className={`px-[10px] py-[4px] rounded-[6px] border ${
                filter === f
                  ? 'bg-newButtonColor border-newButtonColor text-white'
                  : 'border-tableBorder opacity-70 hover:opacity-100'
              }`}
            >
              {f}
            </button>
          ))}
          <Link
            href="/scheduling/new"
            className="px-[10px] py-[5px] rounded-[6px] bg-newButtonColor text-white text-[13px]"
          >
            + New schedule
          </Link>
        </div>
      </div>

      {jobsSwr.error && (
        <div className="text-red-400 text-[13px]">Failed to load: {jobsSwr.error.toString()}</div>
      )}
      {jobsSwr.isLoading && <div className="opacity-70 text-[13px]">Loading…</div>}

      {!jobsSwr.isLoading && grouped.length === 0 && (
        <div className="border border-tableBorder rounded-[8px] p-[24px] text-center opacity-70 text-[13px]">
          No scheduled jobs in this view. Use{' '}
          <Link href="/scheduling/new" className="underline">
            New schedule
          </Link>{' '}
          to plan one.
        </div>
      )}

      {grouped.map(([day, jobs]) => (
        <div key={day} className="border border-tableBorder rounded-[8px] overflow-hidden">
          <div className="bg-newBgColorInner/60 px-[14px] py-[8px] text-[13px] font-bold">
            {day} <span className="opacity-50 font-normal">· {jobs.length} {jobs.length === 1 ? 'job' : 'jobs'}</span>
          </div>
          <div className="divide-y divide-tableBorder">
            {jobs.map((j) => {
              const integ = integrationById.get(j.integrationId);
              return (
                <JobRow
                  key={j.id}
                  job={j}
                  integration={integ}
                  onCancel={() => cancel(j.id)}
                />
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
};

const JobRow: React.FC<{
  job: ScheduledJob;
  integration?: IntegrationLite;
  onCancel: () => void;
}> = ({ job, integration, onCancel }) => {
  const [open, setOpen] = useState(false);
  const isLive = job.status === 'PENDING' || job.status === 'HELD';
  return (
    <div className="px-[14px] py-[10px] hover:bg-boxHover/30 transition-colors">
      <div className="flex items-center gap-[10px]">
        <span className="text-[12px] tabular-nums opacity-70 w-[48px]">{fmtTime(job.scheduledAt)}</span>
        <div className="flex-1 flex items-center gap-[8px] min-w-0">
          {integration?.picture && (
            <img
              src={integration.picture}
              alt=""
              className="w-[24px] h-[24px] rounded-full"
            />
          )}
          <div className="min-w-0">
            <div className="text-[13px] font-bold truncate">
              {integration?.profile ?? integration?.name ?? job.integrationId}
              <span className="ml-[6px] text-[11px] opacity-50 font-normal uppercase">
                {integration?.providerIdentifier ?? '—'}
              </span>
            </div>
            <div className="text-[12px] opacity-70 truncate">{job.caption.slice(0, 100)}</div>
          </div>
        </div>
        <span
          className={`text-[10px] px-[8px] py-[2px] rounded-full text-white whitespace-nowrap ${
            STATUS_COLOUR[job.status]
          }`}
        >
          {job.status}
        </span>
        <button onClick={() => setOpen((o) => !o)} className="text-[11px] opacity-60 hover:opacity-100">
          {open ? 'hide' : 'view'}
        </button>
      </div>

      {open && (
        <div className="mt-[8px] pl-[58px] text-[12px] flex flex-col gap-[4px]">
          {job.hook && (
            <div>
              <span className="opacity-60">Hook:</span> {job.hook}
            </div>
          )}
          {job.holdReason && (
            <div className="text-yellow-400">
              <span className="opacity-60">Held:</span> {job.holdReason}
            </div>
          )}
          {job.errorMessage && (
            <div className="text-red-400">
              <span className="opacity-60">Error:</span> {job.errorMessage}
            </div>
          )}
          {job.externalPostId && (
            <div>
              <span className="opacity-60">External post id:</span> {job.externalPostId}
            </div>
          )}
          {job.attempts > 0 && (
            <div className="opacity-60">Attempts: {job.attempts}</div>
          )}
          <pre className="whitespace-pre-wrap font-sans bg-newBgColorInner/40 p-[8px] rounded-[4px] mt-[4px]">
            {job.caption}
          </pre>
          {isLive && (
            <div className="mt-[4px]">
              <Button onClick={onCancel} secondary>
                Cancel
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
