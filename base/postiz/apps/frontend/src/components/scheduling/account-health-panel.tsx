// SPDX-License-Identifier: AGPL-3.0-or-later
// Somedia — Per-account health view. Lists each integration with a
// 7-day event-count summary and the most recent events. Operator can unpause
// auto-paused accounts after reviewing the cause.
'use client';

import React, { useCallback } from 'react';
import useSWR from 'swr';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { Button } from '@gitroom/react/form/button';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { useUser } from '@gitroom/frontend/components/layout/user.context';

interface HealthEvent {
  id: string;
  integrationId: string;
  type: string;
  severity: 'INFO' | 'WARN' | 'CRITICAL';
  detail: string | null;
  createdAt: string;
}

interface IntegrationHealth {
  id: string;
  name: string;
  profile: string | null;
  picture: string | null;
  providerIdentifier: string;
  disabled: boolean;
  refreshNeeded: boolean;
  createdAt: string;
  autoPaused: boolean;
  eventCounts: Record<string, number>;
  recentEvents: HealthEvent[];
}

const SEVERITY_COLOUR: Record<string, string> = {
  INFO: 'bg-blue-500/60',
  WARN: 'bg-yellow-500/70',
  CRITICAL: 'bg-red-500/80',
};

export const AccountHealthPanel: React.FC = () => {
  const fetch = useFetch();
  const toast = useToaster();
  const user = useUser();

  const fetcher = useCallback(
    async (url: string) => {
      const r = await fetch(url);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json();
    },
    [fetch]
  );

  const { data, error, isLoading, mutate } = useSWR<IntegrationHealth[]>(
    '/account-health/',
    fetcher,
    { refreshInterval: 60000 }
  );

  const unpause = useCallback(
    async (id: string) => {
      try {
        const r = await fetch(`/account-health/${id}/unpause`, { method: 'POST' });
        if (!r.ok) {
          const body = await r.json();
          throw new Error(body?.message ?? `HTTP ${r.status}`);
        }
        toast.show('Unpaused', 'success');
        mutate();
      } catch (e: any) {
        toast.show(`Unpause failed: ${e?.message ?? 'unknown'}`, 'warning');
      }
    },
    [fetch, mutate, toast]
  );

  return (
    <div className="flex flex-col gap-[16px] max-w-[1100px]">
      <div>
        <h1 className="text-[22px] font-bold">Account Health</h1>
        <p className="text-[13px] opacity-70">
          One row per connected account. The Anti-Ban Engine auto-pauses an account when error
          patterns suggest the platform is unhappy. Review and unpause once resolved.
        </p>
      </div>

      {error && <div className="text-red-400 text-[13px]">Failed to load: {error.toString()}</div>}
      {isLoading && <div className="opacity-70 text-[13px]">Loading…</div>}
      {!isLoading && (data ?? []).length === 0 && (
        <div className="border border-tableBorder rounded-[8px] p-[24px] text-center opacity-70 text-[13px]">
          No connected accounts yet.
        </div>
      )}

      {(data ?? []).map((i) => {
        const totalIssues =
          (i.eventCounts.PUBLISH_FAIL ?? 0) +
          (i.eventCounts.RATE_LIMIT_HIT ?? 0) +
          (i.eventCounts.AUTH_FAIL ?? 0) +
          (i.eventCounts.SHADOWBAN_SUSPECT ?? 0);
        const ageDays = Math.max(
          0,
          Math.floor((Date.now() - new Date(i.createdAt).getTime()) / (24 * 60 * 60 * 1000))
        );
        return (
          <div key={i.id} className="border border-tableBorder rounded-[8px] p-[14px] bg-sixth/40">
            <div className="flex items-start gap-[12px] flex-wrap">
              {i.picture ? (
                <img src={i.picture} alt="" className="w-[40px] h-[40px] rounded-full" />
              ) : (
                <div className="w-[40px] h-[40px] rounded-full bg-tableBorder" />
              )}
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-[8px]">
                  <div className="text-[14px] font-bold">{i.profile ?? i.name}</div>
                  <span className="text-[10px] opacity-60 uppercase">{i.providerIdentifier}</span>
                  {i.autoPaused && (
                    <span className="text-[10px] px-[8px] py-[1px] rounded-full bg-red-500/80 text-white">
                      auto-paused
                    </span>
                  )}
                  {i.refreshNeeded && (
                    <span className="text-[10px] px-[8px] py-[1px] rounded-full bg-yellow-500/80 text-white">
                      reconnect needed
                    </span>
                  )}
                </div>
                <div className="text-[12px] opacity-70 mt-[2px]">
                  Connected {ageDays}d ago · 7-day issues: <strong>{totalIssues}</strong>
                </div>
                <div className="flex flex-wrap gap-[6px] mt-[6px]">
                  {Object.entries(i.eventCounts).map(([t, c]) => (
                    <span
                      key={t}
                      className="text-[10px] px-[6px] py-[1px] rounded-full bg-newBgColorInner border border-tableBorder"
                    >
                      {t}: {c}
                    </span>
                  ))}
                  {Object.keys(i.eventCounts).length === 0 && (
                    <span className="text-[10px] opacity-50">No events in last 7d</span>
                  )}
                </div>
              </div>
              {i.autoPaused && user?.isSuperAdmin && (
                <Button onClick={() => unpause(i.id)}>Unpause</Button>
              )}
            </div>

            {i.recentEvents.length > 0 && (
              <div className="mt-[10px] divide-y divide-tableBorder">
                {i.recentEvents.map((e) => (
                  <div key={e.id} className="py-[6px] flex items-center gap-[8px] text-[12px]">
                    <span
                      className={`text-[10px] px-[6px] py-[1px] rounded-full text-white whitespace-nowrap ${
                        SEVERITY_COLOUR[e.severity] ?? 'bg-gray-500/70'
                      }`}
                    >
                      {e.severity}
                    </span>
                    <span className="font-mono opacity-80 whitespace-nowrap">{e.type}</span>
                    <span className="opacity-60 truncate">{e.detail ?? ''}</span>
                    <span className="ml-auto opacity-50 whitespace-nowrap">
                      {new Date(e.createdAt).toLocaleString()}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};
