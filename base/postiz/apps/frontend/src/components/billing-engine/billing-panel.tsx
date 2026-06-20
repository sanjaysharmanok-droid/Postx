// SPDX-License-Identifier: AGPL-3.0-or-later
// Somedia — Plan & usage panel. Workspace-scoped.
'use client';

import React, { useCallback } from 'react';
import useSWR from 'swr';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { Button } from '@gitroom/react/form/button';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { useUser } from '@gitroom/frontend/components/layout/user.context';

interface UsageResponse {
  plan: {
    tier: string;
    status: string;
    provider: string;
    trialEndsAt: string | null;
    currentPeriodEnd: string | null;
  };
  limits: {
    maxConnectedAccounts: number;
    maxPostsPerDay: number;
    maxAiCostUsdPerMonth: number;
    maxXSpendUsdPerMonth: number;
  };
  usage: {
    accounts: number;
    postsToday: number;
    xSpendUsdThisMonth: number;
    aiSpendUsdLast30d: number;
  };
}

interface PlanTier {
  tier: string;
  maxConnectedAccounts: number;
  maxPostsPerDay: number;
  maxAiCostUsdPerMonth: number;
  maxXSpendUsdPerMonth: number;
  monthlyPriceUsd: number;
  monthlyPriceInr: number;
}

export const BillingPanel: React.FC = () => {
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

  const usageSwr = useSWR<UsageResponse>('/somedia-billing/usage', fetcher, {
    refreshInterval: 30000,
  });
  const plansSwr = useSWR<PlanTier[]>('/somedia-billing/plans', fetcher);

  const setTier = useCallback(
    async (tier: string) => {
      try {
        await fetch('/somedia-billing/manual-set-tier', {
          method: 'POST',
          body: JSON.stringify({ tier }),
        });
        toast.show(`Plan set to ${tier}`, 'success');
        usageSwr.mutate();
      } catch (e: any) {
        toast.show(`Failed: ${e?.message ?? 'unknown'}`, 'warning');
      }
    },
    [fetch, toast, usageSwr]
  );

  if (usageSwr.error) return <div className="text-red-400">Failed to load: {usageSwr.error.toString()}</div>;
  if (!usageSwr.data) return <div className="opacity-70 text-[13px]">Loading…</div>;

  const u = usageSwr.data;

  const meters = [
    { label: 'Connected accounts', used: u.usage.accounts, cap: u.limits.maxConnectedAccounts, unit: '' },
    { label: 'Posts today (24h)', used: u.usage.postsToday, cap: u.limits.maxPostsPerDay, unit: '' },
    { label: 'AI spend (30d)', used: u.usage.aiSpendUsdLast30d, cap: u.limits.maxAiCostUsdPerMonth, unit: '$', decimals: 4 },
    { label: 'X spend (this month)', used: u.usage.xSpendUsdThisMonth, cap: u.limits.maxXSpendUsdPerMonth, unit: '$', decimals: 4 },
  ];

  return (
    <div className="flex flex-col gap-[18px] max-w-[1000px]">
      <div>
        <h1 className="text-[22px] font-bold">Plan & usage</h1>
        <p className="text-[13px] opacity-70">
          Your workspace's subscription tier, hard limits, and current usage. Limits are enforced
          before the Anti-Ban Engine — if you'd cross a cap, the schedule call returns 402.
        </p>
      </div>

      {/* ---- Current plan -------------------------------------------------- */}
      <div className="border border-tableBorder rounded-[8px] p-[16px] bg-sixth/40">
        <div className="flex items-center justify-between flex-wrap gap-[10px]">
          <div>
            <div className="text-[11px] opacity-60 uppercase">Current plan</div>
            <div className="text-[24px] font-bold">{u.plan.tier}</div>
            <div className="text-[12px] opacity-70 mt-[2px]">
              {u.plan.status} · {u.plan.provider}
              {u.plan.trialEndsAt && (
                <> · trial ends {new Date(u.plan.trialEndsAt).toLocaleDateString()}</>
              )}
              {u.plan.currentPeriodEnd && !u.plan.trialEndsAt && (
                <> · period ends {new Date(u.plan.currentPeriodEnd).toLocaleDateString()}</>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* ---- Usage meters -------------------------------------------------- */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-[12px]">
        {meters.map((m) => {
          const pct = m.cap > 0 ? Math.min(100, (m.used / m.cap) * 100) : 0;
          const colour =
            pct >= 100 ? 'bg-red-500' : pct >= 80 ? 'bg-yellow-500' : 'bg-green-500/80';
          return (
            <div
              key={m.label}
              className="border border-tableBorder rounded-[8px] p-[12px] bg-newBgColorInner/40"
            >
              <div className="flex items-center justify-between text-[12px]">
                <span className="opacity-70">{m.label}</span>
                <span className="font-mono">
                  {m.unit}
                  {m.decimals != null ? m.used.toFixed(m.decimals) : m.used}{' '}
                  / {m.unit}
                  {m.decimals != null ? m.cap.toFixed(m.decimals) : m.cap}
                </span>
              </div>
              <div className="mt-[6px] w-full h-[6px] bg-newBgColorInner rounded-full overflow-hidden">
                <div className={`h-full transition-all ${colour}`} style={{ width: `${pct}%` }} />
              </div>
            </div>
          );
        })}
      </div>

      {/* ---- Plan tiers ---------------------------------------------------- */}
      {plansSwr.data && (
        <div className="border border-tableBorder rounded-[8px] overflow-hidden">
          <div className="px-[14px] py-[8px] bg-newBgColorInner/60 text-[13px] font-bold">
            Available tiers
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-[12px]">
              <thead className="text-[10px] opacity-60 uppercase">
                <tr>
                  <th className="text-left p-[8px]">Tier</th>
                  <th className="text-right p-[8px]">Accounts</th>
                  <th className="text-right p-[8px]">Posts/day</th>
                  <th className="text-right p-[8px]">AI spend/mo</th>
                  <th className="text-right p-[8px]">X spend/mo</th>
                  <th className="text-right p-[8px]">USD/mo</th>
                  <th className="text-right p-[8px]">INR/mo</th>
                  <th className="text-right p-[8px]">&nbsp;</th>
                </tr>
              </thead>
              <tbody>
                {plansSwr.data.map((p) => (
                  <tr
                    key={p.tier}
                    className={`border-t border-tableBorder/40 ${
                      p.tier === u.plan.tier ? 'bg-sixth' : ''
                    }`}
                  >
                    <td className="p-[8px] font-bold">{p.tier}</td>
                    <td className="text-right p-[8px]">{p.maxConnectedAccounts}</td>
                    <td className="text-right p-[8px]">{p.maxPostsPerDay}</td>
                    <td className="text-right p-[8px]">${p.maxAiCostUsdPerMonth.toFixed(0)}</td>
                    <td className="text-right p-[8px]">${p.maxXSpendUsdPerMonth.toFixed(0)}</td>
                    <td className="text-right p-[8px]">${p.monthlyPriceUsd}</td>
                    <td className="text-right p-[8px]">₹{p.monthlyPriceInr}</td>
                    <td className="text-right p-[8px]">
                      {user?.isSuperAdmin && p.tier !== u.plan.tier && (
                        <Button onClick={() => setTier(p.tier)} secondary>
                          Set
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!user?.isSuperAdmin && (
            <div className="px-[14px] py-[6px] text-[11px] opacity-60 border-t border-tableBorder/40">
              Plan changes happen via Razorpay checkout (operator wires this in production) or via the operator setting the tier manually.
            </div>
          )}
        </div>
      )}
    </div>
  );
};
