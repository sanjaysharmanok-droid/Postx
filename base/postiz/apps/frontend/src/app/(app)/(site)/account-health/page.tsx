// SPDX-License-Identifier: AGPL-3.0-or-later
import { Metadata } from 'next';
import { AccountHealthPanel } from '@gitroom/frontend/components/scheduling/account-health-panel';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Account Health · Somedia',
  description: 'Recent health events per connected account, with operator unpause.',
};

export default function AccountHealthRoute() {
  return (
    <div className="p-[20px] min-h-full overflow-y-auto">
      <AccountHealthPanel />
    </div>
  );
}
