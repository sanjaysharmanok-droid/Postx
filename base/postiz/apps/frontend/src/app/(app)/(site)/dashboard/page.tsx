// SPDX-License-Identifier: AGPL-3.0-or-later
import { Metadata } from 'next';
import { AnalyticsDashboardPanel } from '@gitroom/frontend/components/analytics-engine/dashboard-panel';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Analytics · Somedia',
  description: 'Per-account + workspace insights, best-hour and best-hook analysis.',
};

export default function DashboardRoute() {
  return (
    <div className="p-[20px] min-h-full overflow-y-auto">
      <AnalyticsDashboardPanel />
    </div>
  );
}
