// SPDX-License-Identifier: AGPL-3.0-or-later
import { Metadata } from 'next';
import { BillingPanel } from '@gitroom/frontend/components/billing-engine/billing-panel';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Plan & usage · Somedia',
  description: 'Subscription tier, plan limits, and current usage.',
};

export default function BillingRoute() {
  return (
    <div className="p-[20px] min-h-full overflow-y-auto">
      <BillingPanel />
    </div>
  );
}
