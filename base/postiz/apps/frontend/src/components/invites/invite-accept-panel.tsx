// SPDX-License-Identifier: AGPL-3.0-or-later
// Somedia — Public invite-accept landing.
// Flow:
//   1. Fetch invite preview (no auth) → show "X invited you to Y"
//   2. If user not logged in → CTA: "Sign in to accept" or "Register"
//   3. If logged in → "Accept" button → calls authenticated endpoint → redirect home
'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import useSWR from 'swr';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { Button } from '@gitroom/react/form/button';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { useUser } from '@gitroom/frontend/components/layout/user.context';

interface InvitePreview {
  token: string;
  status: 'PENDING' | 'ACCEPTED' | 'EXPIRED' | 'REVOKED';
  role: 'ADMIN' | 'MEMBER' | 'CONNECTOR';
  email: string | null;
  noteForRecipient: string | null;
  organization: { id: string; name: string };
  createdBy: { name: string | null; email: string | null; avatar: string | null };
  expiresAt: string;
}

const ROLE_LABEL = {
  ADMIN: 'Admin (manage all accounts)',
  MEMBER: 'Member (post + connect own accounts)',
  CONNECTOR: 'Connector (connect one social account)',
};

export const InviteAcceptPanel: React.FC<{ token: string }> = ({ token }) => {
  const fetch = useFetch();
  const router = useRouter();
  const toast = useToaster();
  const user = useUser();

  const [accepting, setAccepting] = useState(false);

  const fetcher = useCallback(
    async (url: string) => {
      const r = await fetch(url);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json();
    },
    [fetch]
  );

  const { data, error, isLoading, mutate } = useSWR<InvitePreview>(
    `/public-invites/preview/${token}`,
    fetcher
  );

  const accept = useCallback(async () => {
    setAccepting(true);
    try {
      const r = await fetch(`/invites/accept/${token}`, { method: 'POST' });
      const body = await r.json();
      if (!r.ok) throw new Error(body?.message ?? `HTTP ${r.status}`);
      toast.show('Invite accepted', 'success');
      // Land them on the home dashboard with the new org context.
      router.push('/launches');
    } catch (e: any) {
      toast.show(`Accept failed: ${e?.message ?? 'unknown'}`, 'warning');
    } finally {
      setAccepting(false);
    }
  }, [fetch, token, router, toast]);

  // After login, the user lands back here; auto-mutate so the buttons update.
  useEffect(() => {
    if (user) mutate();
  }, [user, mutate]);

  if (isLoading) return <div className="opacity-70">Loading…</div>;
  if (error || !data) {
    return (
      <div className="border border-tableBorder rounded-[8px] p-[20px] max-w-[440px] text-center">
        <h1 className="text-[20px] font-bold mb-[6px]">Invite not found</h1>
        <p className="text-[13px] opacity-70 mb-[12px]">
          The link may be wrong or the invite was revoked.
        </p>
        <Link href="/" className="underline text-[13px]">Go home</Link>
      </div>
    );
  }

  const isPending = data.status === 'PENDING';
  const isWrongEmail = data.email && user && user.email.toLowerCase() !== data.email.toLowerCase();

  return (
    <div className="border border-tableBorder rounded-[12px] p-[24px] max-w-[480px] bg-sixth/40">
      <div className="text-[12px] opacity-60">You've been invited to</div>
      <h1 className="text-[24px] font-bold leading-tight">{data.organization.name}</h1>
      <div className="mt-[10px] flex items-center gap-[10px]">
        {data.createdBy.avatar && (
          <img src={data.createdBy.avatar} alt="" className="w-[32px] h-[32px] rounded-full" />
        )}
        <div className="text-[13px]">
          by <strong>{data.createdBy.name ?? data.createdBy.email}</strong>
        </div>
      </div>

      <div className="mt-[14px] text-[12px] flex items-center gap-[8px] flex-wrap">
        <span className="px-[8px] py-[2px] rounded-full bg-newBgColorInner border border-tableBorder">
          {ROLE_LABEL[data.role]}
        </span>
        {data.email && (
          <span className="opacity-60">Reserved for {data.email}</span>
        )}
        <span className="opacity-60">
          · expires {new Date(data.expiresAt).toLocaleDateString()}
        </span>
      </div>

      {data.noteForRecipient && (
        <div className="mt-[14px] p-[12px] bg-newBgColorInner/40 border-l-2 border-newButtonColor text-[13px] italic">
          “{data.noteForRecipient}”
        </div>
      )}

      <div className="mt-[20px] flex flex-col gap-[10px]">
        {!isPending && (
          <div
            className={`text-[13px] p-[10px] rounded-[6px] ${
              data.status === 'ACCEPTED'
                ? 'bg-green-500/10 text-green-400 border border-green-500/40'
                : 'bg-yellow-500/10 text-yellow-400 border border-yellow-500/40'
            }`}
          >
            This invite is <strong>{data.status.toLowerCase()}</strong>.{' '}
            {data.status === 'ACCEPTED' && 'Already in your account.'}
            {data.status === 'EXPIRED' && 'Ask the inviter for a new one.'}
            {data.status === 'REVOKED' && 'The inviter cancelled this link.'}
          </div>
        )}

        {isPending && !user && (
          <>
            <Link
              href={`/auth/login?returnUrl=${encodeURIComponent(`/invite/${token}`)}`}
              className="px-[14px] py-[10px] rounded-[6px] bg-newButtonColor text-white text-center text-[13px]"
            >
              Sign in to accept
            </Link>
            <Link
              href={`/auth/register?returnUrl=${encodeURIComponent(`/invite/${token}`)}`}
              className="text-[13px] underline text-center opacity-80 hover:opacity-100"
            >
              Or create a new account
            </Link>
          </>
        )}

        {isPending && user && !isWrongEmail && (
          <Button onClick={accept} loading={accepting}>
            Accept invite
          </Button>
        )}

        {isPending && user && isWrongEmail && (
          <div className="text-[13px] p-[10px] rounded-[6px] bg-yellow-500/10 text-yellow-400 border border-yellow-500/40">
            This invite is reserved for <strong>{data.email}</strong>. Sign out and use that email to accept.
          </div>
        )}
      </div>
    </div>
  );
};
