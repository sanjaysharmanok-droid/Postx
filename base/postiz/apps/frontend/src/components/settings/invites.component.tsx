// SPDX-License-Identifier: AGPL-3.0-or-later
// Somedia — Settings → Invites tab. Owner creates invite links → copy → send.
'use client';

import React, { useCallback, useState } from 'react';
import useSWR from 'swr';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { Button } from '@gitroom/react/form/button';
import { Input } from '@gitroom/react/form/input';
import { Textarea } from '@gitroom/react/form/textarea';
import { useToaster } from '@gitroom/react/toaster/toaster';
import copy from 'copy-to-clipboard';

interface Invite {
  id: string;
  organizationId: string;
  token: string;
  email: string | null;
  role: 'ADMIN' | 'MEMBER' | 'CONNECTOR';
  status: 'PENDING' | 'ACCEPTED' | 'EXPIRED' | 'REVOKED';
  expiresAt: string;
  acceptedAt: string | null;
  noteForRecipient: string | null;
  createdAt: string;
}

const ROLE_OPTIONS = [
  { id: 'CONNECTOR', label: 'Connector', help: 'Can only connect one social account (perfect for agency clients)' },
  { id: 'MEMBER',    label: 'Member',    help: 'Can connect their own accounts and post' },
  { id: 'ADMIN',     label: 'Admin',     help: 'Can invite others + manage all accounts in this workspace' },
];

const STATUS_COLOUR: Record<Invite['status'], string> = {
  PENDING:  'bg-blue-500/70',
  ACCEPTED: 'bg-green-500/80',
  EXPIRED:  'bg-gray-500/60',
  REVOKED:  'bg-red-500/70',
};

export const InvitesComponent: React.FC = () => {
  const fetch = useFetch();
  const toast = useToaster();

  const [creating, setCreating] = useState(false);
  const [draftRole, setDraftRole] = useState<'ADMIN' | 'MEMBER' | 'CONNECTOR'>('CONNECTOR');
  const [draftEmail, setDraftEmail] = useState('');
  const [draftNote, setDraftNote] = useState('');
  const [draftExpiry, setDraftExpiry] = useState('7');

  const fetcher = useCallback(
    async (url: string) => {
      const r = await fetch(url);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json();
    },
    [fetch]
  );

  const { data, error, mutate, isLoading } = useSWR<Invite[]>(
    '/invites/',
    fetcher,
    { refreshInterval: 30_000 }
  );

  const create = useCallback(async () => {
    setCreating(true);
    try {
      const r = await fetch('/invites/', {
        method: 'POST',
        body: JSON.stringify({
          role: draftRole,
          email: draftEmail || undefined,
          noteForRecipient: draftNote || undefined,
          expiresInDays: Number(draftExpiry) || 7,
        }),
      });
      const body = await r.json();
      if (!r.ok) throw new Error(body?.message ?? `HTTP ${r.status}`);
      toast.show('Invite created — link copied', 'success');
      const link = inviteLink(body.token);
      copy(link);
      setDraftEmail('');
      setDraftNote('');
      mutate();
    } catch (e: any) {
      toast.show(`Create failed: ${e?.message ?? 'unknown'}`, 'warning');
    } finally {
      setCreating(false);
    }
  }, [draftRole, draftEmail, draftNote, draftExpiry, fetch, mutate, toast]);

  const copyLink = (token: string) => {
    copy(inviteLink(token));
    toast.show('Link copied', 'success');
  };

  const revoke = async (id: string) => {
    try {
      await fetch(`/invites/${id}`, { method: 'DELETE' });
      toast.show('Revoked', 'success');
      mutate();
    } catch (e: any) {
      toast.show(`Revoke failed: ${e?.message ?? 'unknown'}`, 'warning');
    }
  };

  return (
    <div className="flex flex-col gap-[16px]">
      <div>
        <h2 className="text-[18px] font-bold">Invites</h2>
        <p className="text-[13px] opacity-70">
          Send a single-use, expiring link to a teammate or client. They open it, sign in, and connect their
          social account — which lands in this workspace with your attribution.
        </p>
      </div>

      {/* ---- Create form ----------------------------------------------------- */}
      <div className="border border-tableBorder rounded-[8px] p-[14px] bg-sixth/40">
        <div className="text-[13px] font-bold mb-[10px]">Create invite</div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-[10px]">
          <div>
            <label className="text-[12px] opacity-80 block mb-[4px]">Role</label>
            <div className="flex flex-col gap-[6px]">
              {ROLE_OPTIONS.map((o) => (
                <button
                  key={o.id}
                  onClick={() => setDraftRole(o.id as any)}
                  className={`text-left p-[8px] rounded-[6px] border text-[12px] ${
                    draftRole === o.id
                      ? 'border-newButtonColor bg-sixth'
                      : 'border-tableBorder hover:bg-boxHover/30'
                  }`}
                >
                  <div className="font-bold">{o.label}</div>
                  <div className="opacity-60">{o.help}</div>
                </button>
              ))}
            </div>
          </div>
          <div className="flex flex-col gap-[10px]">
            <div>
              <Input
                disableForm
                label="Lock to email (optional)"
                type="email"
                placeholder="client@example.com"
                value={draftEmail}
                onChange={(e: any) => setDraftEmail(e?.target?.value ?? '')}
                name="inviteEmail"
              />
            </div>
            <div>
              <Input
                disableForm
                label="Expires in (days)"
                type="number"
                min={1}
                max={30}
                value={draftExpiry}
                onChange={(e: any) => setDraftExpiry(e?.target?.value ?? '7')}
                name="expiresInDays"
              />
            </div>
            <div>
              <Textarea
                disableForm
                label="Note for recipient (optional)"
                rows={2}
                placeholder="Hey! Connect your IG so I can manage scheduling for you."
                value={draftNote}
                onChange={(e: any) => setDraftNote(e?.target?.value ?? '')}
                name="noteForRecipient"
              />
            </div>
            <div>
              <Button onClick={create} loading={creating}>
                Create + copy link
              </Button>
            </div>
          </div>
        </div>
      </div>

      {/* ---- Existing list -------------------------------------------------- */}
      {error && <div className="text-red-400 text-[13px]">Failed to load: {error.toString()}</div>}
      {isLoading && <div className="opacity-70 text-[13px]">Loading…</div>}
      {!isLoading && (data ?? []).length === 0 && (
        <div className="opacity-70 text-[13px]">No invites yet.</div>
      )}

      {(data ?? []).map((inv) => (
        <div key={inv.id} className="border border-tableBorder rounded-[8px] p-[12px] bg-newBgColorInner/40">
          <div className="flex items-start justify-between flex-wrap gap-[8px]">
            <div className="min-w-0">
              <div className="flex items-center gap-[6px] flex-wrap">
                <span
                  className={`text-[10px] px-[8px] py-[1px] rounded-full text-white ${STATUS_COLOUR[inv.status]}`}
                >
                  {inv.status}
                </span>
                <span className="text-[11px] uppercase opacity-60 font-mono">{inv.role}</span>
                {inv.email && <span className="text-[12px]">{inv.email}</span>}
              </div>
              <div className="text-[11px] opacity-60 mt-[2px]">
                Expires {new Date(inv.expiresAt).toLocaleDateString()} · created{' '}
                {new Date(inv.createdAt).toLocaleDateString()}
                {inv.acceptedAt && (
                  <> · accepted {new Date(inv.acceptedAt).toLocaleDateString()}</>
                )}
              </div>
              {inv.noteForRecipient && (
                <div className="text-[12px] mt-[4px] opacity-80">{inv.noteForRecipient}</div>
              )}
            </div>
            <div className="flex items-center gap-[6px]">
              {inv.status === 'PENDING' && (
                <>
                  <Button onClick={() => copyLink(inv.token)} secondary>
                    Copy link
                  </Button>
                  <Button onClick={() => revoke(inv.id)} secondary>
                    Revoke
                  </Button>
                </>
              )}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
};

function inviteLink(token: string) {
  if (typeof window === 'undefined') return `/invite/${token}`;
  return `${window.location.origin}/invite/${token}`;
}
