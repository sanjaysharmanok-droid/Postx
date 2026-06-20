// SPDX-License-Identifier: AGPL-3.0-or-later
// Somedia — Analytics dashboard. Workspace-scoped.
//   Headline tiles · Best hours bar · Per-account table · Top hooks list.
'use client';

import React, { useCallback, useState } from 'react';
import useSWR from 'swr';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { Button } from '@gitroom/react/form/button';
import { useToaster } from '@gitroom/react/toaster/toaster';

interface Summary {
  windowDays: number;
  postsPublished: number;
  totalReach: number;
  totalImpressions: number;
  totalLikes: number;
  totalComments: number;
  totalShares: number;
  totalSaves: number;
  followerCountByIntegration: { integrationId: string; latest: number | null }[];
}
interface AccountRow {
  integrationId: string;
  integrationName: string | null;
  integrationProfile: string | null;
  platform: string;
  postsPublished: number;
  reach: number;
  impressions: number;
  likes: number;
  comments: number;
  shares: number;
  followers: number | null;
}
interface BestHook {
  hook: string;
  posts: number;
  avgEngagement: number;
  totalEngagement: number;
}
interface BestHourBucket {
  hour: number;
  posts: number;
  avgEngagement: number;
}

const WINDOW_OPTIONS = [7, 14, 30, 60, 90];

export const AnalyticsDashboardPanel: React.FC = () => {
  const fetch = useFetch();
  const toast = useToaster();
  const [windowDays, setWindowDays] = useState(30);
  const [syncing, setSyncing] = useState(false);

  const fetcher = useCallback(
    async (url: string) => {
      const r = await fetch(url);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json();
    },
    [fetch]
  );

  const summarySwr = useSWR<Summary>(
    `/analytics-engine/summary?windowDays=${windowDays}`,
    fetcher,
    { refreshInterval: 60000 }
  );
  const byAccountSwr = useSWR<AccountRow[]>(
    `/analytics-engine/by-account?windowDays=${windowDays}`,
    fetcher,
    { refreshInterval: 60000 }
  );
  const hooksSwr = useSWR<BestHook[]>(
    `/analytics-engine/best-hooks?windowDays=${Math.max(windowDays, 30)}`,
    fetcher
  );
  const hoursSwr = useSWR<BestHourBucket[]>(
    `/analytics-engine/best-hours?windowDays=${Math.max(windowDays, 30)}`,
    fetcher
  );

  const sync = useCallback(async () => {
    setSyncing(true);
    try {
      const r = await fetch('/analytics-engine/sync', { method: 'POST' });
      const body = await r.json();
      toast.show(
        `Sync done · ${body.attempted ?? 0} posts (ok=${body.ok ?? 0}, skipped=${body.skipped ?? 0}, failed=${body.failed ?? 0})`,
        'success'
      );
      summarySwr.mutate();
      byAccountSwr.mutate();
      hooksSwr.mutate();
      hoursSwr.mutate();
    } catch (e: any) {
      toast.show(`Sync failed: ${e?.message ?? 'unknown'}`, 'warning');
    } finally {
      setSyncing(false);
    }
  }, [fetch, toast, summarySwr, byAccountSwr, hooksSwr, hoursSwr]);

  const summary = summarySwr.data;
  const engagementRate =
    summary && summary.totalImpressions > 0
      ? ((summary.totalLikes + summary.totalComments + summary.totalShares) / summary.totalImpressions) * 100
      : 0;

  return (
    <div className="flex flex-col gap-[20px] max-w-[1200px]">
      <div className="flex items-center justify-between flex-wrap gap-[10px]">
        <div>
          <h1 className="text-[22px] font-bold">Analytics</h1>
          <p className="text-[13px] opacity-70">
            Aggregated metrics across all your connected accounts. Auto-collected every 6 hours;
            click Sync now to pull immediately.
          </p>
        </div>
        <div className="flex items-center gap-[8px]">
          <div className="flex items-center gap-[6px] text-[13px]">
            {WINDOW_OPTIONS.map((d) => (
              <button
                key={d}
                onClick={() => setWindowDays(d)}
                className={`px-[10px] py-[4px] rounded-[6px] border ${
                  windowDays === d
                    ? 'bg-newButtonColor border-newButtonColor text-white'
                    : 'border-tableBorder opacity-70 hover:opacity-100'
                }`}
              >
                {d}d
              </button>
            ))}
          </div>
          <Button onClick={sync} loading={syncing} secondary>
            Sync now
          </Button>
        </div>
      </div>

      {/* ---- Headline tiles ----------------------------------------------- */}
      {summary && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-[12px]">
          <Tile label="Posts published" value={fmt(summary.postsPublished)} />
          <Tile label="Total reach" value={fmt(summary.totalReach)} />
          <Tile label="Impressions" value={fmt(summary.totalImpressions)} />
          <Tile label="Engagement rate" value={`${engagementRate.toFixed(2)}%`} />
          <Tile label="Likes" value={fmt(summary.totalLikes)} />
          <Tile label="Comments" value={fmt(summary.totalComments)} />
          <Tile label="Shares" value={fmt(summary.totalShares)} />
          <Tile label="Saves" value={fmt(summary.totalSaves)} />
        </div>
      )}

      {summary && summary.postsPublished === 0 && (
        <div className="border border-tableBorder rounded-[8px] p-[16px] text-[13px] opacity-80 bg-newBgColorInner/40">
          No analytics yet. The collector runs after you publish your first post and waits 6 hours
          to gather meaningful platform numbers. You can press <strong>Sync now</strong> to force a pull.
        </div>
      )}

      {/* ---- Best hours bar ---------------------------------------------- */}
      {hoursSwr.data && hoursSwr.data.length > 0 && (
        <div className="border border-tableBorder rounded-[8px] p-[14px] bg-sixth/40">
          <div className="text-[13px] font-bold mb-[8px]">Best time to post (UTC, by avg engagement)</div>
          <BestHoursBar buckets={hoursSwr.data} />
        </div>
      )}

      {/* ---- Per-account table ------------------------------------------- */}
      {byAccountSwr.data && byAccountSwr.data.length > 0 && (
        <div className="border border-tableBorder rounded-[8px] overflow-hidden">
          <div className="px-[14px] py-[8px] bg-newBgColorInner/60 text-[13px] font-bold">
            Per account
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead className="text-[11px] opacity-60 uppercase">
                <tr>
                  <th className="text-left p-[10px]">Account</th>
                  <th className="text-right p-[10px]">Posts</th>
                  <th className="text-right p-[10px]">Reach</th>
                  <th className="text-right p-[10px]">Impressions</th>
                  <th className="text-right p-[10px]">Likes</th>
                  <th className="text-right p-[10px]">Comments</th>
                  <th className="text-right p-[10px]">Shares</th>
                  <th className="text-right p-[10px]">Followers</th>
                </tr>
              </thead>
              <tbody>
                {byAccountSwr.data.map((r) => (
                  <tr key={r.integrationId} className="border-t border-tableBorder/40">
                    <td className="p-[10px]">
                      <div className="font-bold">{r.integrationProfile ?? r.integrationName}</div>
                      <div className="text-[10px] uppercase opacity-50">{r.platform}</div>
                    </td>
                    <td className="text-right p-[10px]">{r.postsPublished}</td>
                    <td className="text-right p-[10px]">{fmt(r.reach)}</td>
                    <td className="text-right p-[10px]">{fmt(r.impressions)}</td>
                    <td className="text-right p-[10px]">{fmt(r.likes)}</td>
                    <td className="text-right p-[10px]">{fmt(r.comments)}</td>
                    <td className="text-right p-[10px]">{fmt(r.shares)}</td>
                    <td className="text-right p-[10px] opacity-80">
                      {r.followers != null ? fmt(r.followers) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ---- Top hooks --------------------------------------------------- */}
      {hooksSwr.data && hooksSwr.data.length > 0 && (
        <div className="border border-tableBorder rounded-[8px] p-[14px] bg-sixth/40">
          <div className="text-[13px] font-bold mb-[10px]">Top hooks (by avg engagement)</div>
          <div className="flex flex-col gap-[8px]">
            {hooksSwr.data.slice(0, 8).map((h, i) => (
              <div key={i} className="flex items-start gap-[10px] p-[8px] rounded-[6px] bg-newBgColorInner/40">
                <div className="text-[12px] tabular-nums opacity-60 w-[24px]">#{i + 1}</div>
                <div className="flex-1 text-[13px]">{h.hook}</div>
                <div className="text-[12px] tabular-nums whitespace-nowrap">
                  <span className="font-bold">{(h.avgEngagement * 100).toFixed(2)}%</span>{' '}
                  <span className="opacity-60">over {h.posts} {h.posts === 1 ? 'post' : 'posts'}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

const Tile: React.FC<{ label: string; value: string }> = ({ label, value }) => (
  <div className="border border-tableBorder rounded-[8px] p-[14px] bg-sixth/40">
    <div className="text-[11px] uppercase opacity-60">{label}</div>
    <div className="text-[24px] font-bold mt-[2px]">{value}</div>
  </div>
);

const BestHoursBar: React.FC<{ buckets: BestHourBucket[] }> = ({ buckets }) => {
  const byHour = new Map<number, BestHourBucket>();
  for (const b of buckets) byHour.set(b.hour, b);
  const all = Array.from({ length: 24 }, (_, h) => byHour.get(h));
  const max = Math.max(0.001, ...all.map((b) => b?.avgEngagement ?? 0));
  return (
    <div className="flex items-end gap-[2px] h-[120px]">
      {all.map((b, h) => {
        const heightPct = b ? Math.max(2, (b.avgEngagement / max) * 100) : 2;
        const intensity = b ? Math.round((b.avgEngagement / max) * 100) : 0;
        const colour =
          intensity >= 80 ? 'bg-green-500/80' :
          intensity >= 50 ? 'bg-green-500/60' :
          intensity >= 25 ? 'bg-blue-500/50' :
          'bg-gray-500/30';
        return (
          <div key={h} className="flex-1 flex flex-col items-center gap-[2px]">
            <div
              className={`w-full rounded-t-[3px] transition-all ${colour}`}
              style={{ height: `${heightPct}%` }}
              title={
                b
                  ? `${h.toString().padStart(2, '0')}:00 UTC — ${(b.avgEngagement * 100).toFixed(2)}% avg, ${b.posts} posts`
                  : `${h.toString().padStart(2, '0')}:00 UTC — no data`
              }
            />
            {h % 3 === 0 && <div className="text-[9px] opacity-50">{h}</div>}
          </div>
        );
      })}
    </div>
  );
};

function fmt(n: number) {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return n.toString();
}
