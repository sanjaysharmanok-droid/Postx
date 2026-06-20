// SPDX-License-Identifier: AGPL-3.0-or-later
import { Metadata } from 'next';
import { ApprovalQueuePanel } from '@gitroom/frontend/components/ai-engine/approval-queue-panel';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'AI Approval Queue · Somedia',
  description: 'Review AI-generated drafts before scheduling.',
};

export default function ApprovalRoute() {
  return (
    <div className="p-[20px] min-h-full overflow-y-auto">
      <ApprovalQueuePanel />
    </div>
  );
}
