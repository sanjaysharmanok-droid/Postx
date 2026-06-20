// SPDX-License-Identifier: AGPL-3.0-or-later
import { Metadata } from 'next';
import { XCostPanel } from '@gitroom/frontend/components/x-cost/x-cost-panel';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'X spend · Somedia',
  description: 'Per-workspace X (Twitter) API spend + monthly budget cap.',
};

export default function XCostRoute() {
  return (
    <div className="p-[20px] min-h-full overflow-y-auto">
      <XCostPanel />
    </div>
  );
}
