// SPDX-License-Identifier: AGPL-3.0-or-later
// Somedia — X (Twitter) spend dashboard + monthly cap setter.
'use client';

import React, { useCallback, useState } from 'react';
import useSWR from 'swr';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { Button } from '@gitroom/react/form/button';
import { Input } from '@gitroom/react/form/input';
import { useToaster } from '@gitroom/react/toaster/toaster';

interface SpendByType {
  type: 'TEXT' | 'LINK' | 'READ';
  count: number;
  costMicroUsd: number;
  costUsd: number;
}
interface Spend {
  monthBucket: string;
  capMicroUsd: number | null;
  capUsd: number | null;
  spentMicroUsd: number;
  spentUsd: number;
  remainingMicroUsd: number | null;
  remainingUsd: number | null;
  byType: SpendByType[];
}

export const XCostPanel: React.FC = () => {
  const fetch = useFetch();
  const toast = useToaster();
  const [editing, setEditing] = useState(false);
  const [draftCap, setDraftCap] = useState('');

  const fetcher = useCallback(
    async (url: string) => {
      const r = await fetch(url);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json();
    },
    [fetch]
  );

  const spendSwr = useSWR<Spend>('/x-cost/spend', fetcher, { refreshInterval: 30000 });

  const saveBudget = useCallback(async () => {
    const num = draftCap === '' ? null : Number(draftCap);
    if (num !== null && (!Number.isFinite(num) || num < 0)) {
      toast.show('Enter a positive USD amount, or empty to remove the cap', 'warning');
      return;
    }
    try {
      await fetch('/x-cost/budget', {
        method: 'POST',
        body: JSON.stringify({ capUsd: num }),
      });
      toast.show(num ? `Cap set to $${num}` : 'Cap removed', 'success');
      setEditing(false);
      spendSwr.mutate();
    } catch (e: any) {
      toast.show(`Save failed: ${e?.message ?? 'unknown'}`, 'warning');
    }
  }, [draftCap, fetch, spendSwr, toast]);

  if (spendSwr.error) return <div className="text-red-400">Failed to load: {spendSwr.error.toString()}</div>;
  if (!spendSwr.data) return <div className="opacity-70 text-[13px]">Loading…</div>;

  const { capUsd, spentUsd, remainingUsd, byType, monthBucket } = spendSwr.data;
  const pct = capUsd != null && capUsd > 0 ? Math.min(100, Math.round((spentUsd / capUsd) * 100)) : 0;

  return (
    <div className="flex flex-col gap-[20px] max-w-[820px]">
      <div>
        <h1 className="text-[22px] font-bold">X (Twitter) spend</h1>
        <p className="text-[13px] opacity-70">
          X v2 is pay-per-use in 2026. Regular text posts cost ~$0.015 each; link posts cost ~$0.20
          (about 13× more). The Anti-Ban planner blocks X jobs that would push this workspace over
          the monthly cap.
        </p>
      </div>

      <div className="border border-tableBorder rounded-[8px] p-[16px] bg-sixth/40">
        <div className="flex items-center justify-between mb-[10px] flex-wrap gap-[10px]">
          <div>
            <div className="text-[12px] opacity-60">Month {monthBucket}</div>
            <div className="text-[26px] font-bold">
              ${spentUsd.toFixed(4)}{' '}
              {capUsd != null && (
                <span className="text-[14px] opacity-60 font-normal">
                  / ${capUsd.toFixed(2)} cap
                </span>
              )}
            </div>
            {capUsd == null && (
              <div className="text-[11px] opacity-60">No monthly cap set — set one below to gate spend.</div>
            )}
          </div>
          <div className="text-right text-[12px] opacity-70">
            {capUsd != null && remainingUsd != null && (
              <>
                <div>${remainingUsd.toFixed(4)} remaining</div>
                <div>{pct}% used</div>
              </>
            )}
          </div>
        </div>

        {capUsd != null && (
          <div className="w-full h-[8px] bg-newBgColorInner rounded-full overflow-hidden">
            <div
              className={`h-full transition-all ${
                pct >= 100 ? 'bg-red-500' : pct >= 80 ? 'bg-yellow-500' : 'bg-green-500/80'
              }`}
              style={{ width: `${pct}%` }}
            />
          </div>
        )}

        <div className="mt-[14px] flex items-center justify-between flex-wrap gap-[8px]">
          {!editing ? (
            <>
              <div className="text-[12px] opacity-70">
                Monthly cap: {capUsd != null ? `$${capUsd.toFixed(2)}` : 'none'}
              </div>
              <Button
                onClick={() => {
                  setDraftCap(capUsd != null ? capUsd.toString() : '');
                  setEditing(true);
                }}
                secondary
              >
                {capUsd != null ? 'Change cap' : 'Set cap'}
              </Button>
            </>
          ) : (
            <div className="flex items-center gap-[8px] w-full">
              <span className="text-[12px] opacity-70">USD per month:</span>
              <div className="flex-1 max-w-[200px]">
                <Input
                  disableForm
                  label="Cap (USD per month)"
                  type="number"
                  step="0.01"
                  min={0}
                  placeholder="e.g. 50"
                  value={draftCap}
                  onChange={(e: any) => setDraftCap(e?.target?.value ?? '')}
                  name="capUsd"
                />
              </div>
              <Button onClick={saveBudget}>Save</Button>
              <Button onClick={() => setEditing(false)} secondary>
                Cancel
              </Button>
            </div>
          )}
        </div>
      </div>

      {byType.length > 0 && (
        <div className="border border-tableBorder rounded-[8px] p-[16px] bg-newBgColorInner/40">
          <div className="text-[13px] font-bold mb-[8px]">This month, by post type</div>
          <table className="w-full text-[13px]">
            <thead className="text-[11px] opacity-60 uppercase">
              <tr>
                <th className="text-left py-[4px]">Type</th>
                <th className="text-right py-[4px]">Count</th>
                <th className="text-right py-[4px]">Avg</th>
                <th className="text-right py-[4px]">Total</th>
              </tr>
            </thead>
            <tbody>
              {byType.map((row) => (
                <tr key={row.type} className="border-t border-tableBorder/40">
                  <td className="py-[6px]">
                    <span className="font-mono">{row.type}</span>
                    {row.type === 'LINK' && (
                      <span className="ml-[6px] text-[10px] text-yellow-400">expensive</span>
                    )}
                  </td>
                  <td className="text-right">{row.count}</td>
                  <td className="text-right">${(row.costUsd / Math.max(1, row.count)).toFixed(4)}</td>
                  <td className="text-right font-bold">${row.costUsd.toFixed(4)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
