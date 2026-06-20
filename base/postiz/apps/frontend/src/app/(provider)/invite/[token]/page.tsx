// SPDX-License-Identifier: AGPL-3.0-or-later
import { Metadata } from 'next';
import { InviteAcceptPanel } from '@gitroom/frontend/components/invites/invite-accept-panel';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: "You're invited · Somedia",
  description: 'Connect your social account to a workspace.',
};

export default async function InvitePage(props: { params: Promise<{ token: string }> }) {
  const { token } = await props.params;
  return (
    <div className="min-h-screen flex items-center justify-center p-[20px]">
      <InviteAcceptPanel token={token} />
    </div>
  );
}
