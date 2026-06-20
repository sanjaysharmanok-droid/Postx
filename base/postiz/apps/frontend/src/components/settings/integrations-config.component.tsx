// SPDX-License-Identifier: AGPL-3.0-or-later
// Somedia — Settings → Integrations UI for the encrypted AppConfig store.
// Spec C1: operator never edits .env; all platform/AI/payment keys live here.
'use client';

import React, { useCallback, useMemo, useState } from 'react';
import useSWR from 'swr';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { Button } from '@gitroom/react/form/button';
import { Input } from '@gitroom/react/form/input';
import { useToaster } from '@gitroom/react/toaster/toaster';

// ---- Types matching the backend ----------------------------------------------------------

type Scope = 'ORGANIZATION' | 'GLOBAL';

interface ProviderMeta {
  id: string;
  keys: string[];
}

interface ConfigRow {
  id: string;
  scope: Scope;
  organizationId: string | null;
  key: string;
  hint: string | null;
  description: string | null;
  updatedById: string | null;
  createdAt: string;
  updatedAt: string;
}

interface TestResult {
  ok: boolean;
  detail?: string;
}

interface PlatformReadiness {
  id: string;
  label: string;
  requiredKeys: string[];
  setKeys: string[];
  ready: boolean;
}

// ---- Provider display metadata -----------------------------------------------------------

const PROVIDER_DISPLAY: Record<string, { label: string; blurb: string }> = {
  meta: {
    label: 'Meta (Facebook / Instagram / Threads)',
    blurb:
      'Your Meta App credentials. Required for Instagram + Threads OAuth and publishing. Get them from developers.facebook.com.',
  },
  x: {
    label: 'X (Twitter)',
    blurb:
      'X API v2 keys. Note: posting on X is pay-per-use (~$0.015/post, ~$0.20 for link posts).',
  },
  openrouter: {
    label: 'OpenRouter',
    blurb: 'Hosted multi-LLM gateway. One key, many models. Used by the AI content engine.',
  },
  ollama: {
    label: 'Ollama (self-hosted LLM)',
    blurb:
      'URL of your Ollama server (default http://localhost:11434). Use if you self-host models on a GPU.',
  },
  openai: {
    label: 'OpenAI (direct)',
    blurb: 'Direct OpenAI API key. Most users prefer OpenRouter — set this only if you must.',
  },
  r2: {
    label: 'Cloudflare R2 / S3 storage',
    blurb: 'Object storage for media. Public URLs are required by Instagram + Threads.',
  },
  smtp: {
    label: 'SMTP (transactional email)',
    blurb: 'Used for invite emails, activation links, and notifications.',
  },
  razorpay: {
    label: 'Razorpay (payments)',
    blurb: 'India-friendly payment gateway. Required if you sell subscriptions.',
  },
};

// ---- Component ---------------------------------------------------------------------------

export const IntegrationsConfigComponent: React.FC = () => {
  const fetch = useFetch();
  const toast = useToaster();
  // Operator-only screen: default to GLOBAL (platform-wide credentials).
  // ORGANIZATION scope is shown as a small toggle only for testing; in practice
  // every key set here is GLOBAL. End users never reach this component (gated
  // by user.isSuperAdmin in settings.component.tsx).
  const [scope, setScope] = useState<Scope>('GLOBAL');

  const fetcher = useCallback(
    async (url: string) => {
      const r = await fetch(url);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json();
    },
    [fetch]
  );

  const providersSwr = useSWR<ProviderMeta[]>('/app-config/providers', fetcher);
  const configsSwr = useSWR<ConfigRow[]>(`/app-config/?scope=${scope}`, fetcher);
  const readinessSwr = useSWR<PlatformReadiness[]>(`/platform-readiness/`, fetcher);

  // Map of "key" -> existing row, for showing hints
  const rowByKey = useMemo(() => {
    const m = new Map<string, ConfigRow>();
    (configsSwr.data ?? []).forEach((r) => m.set(r.key, r));
    return m;
  }, [configsSwr.data]);

  if (providersSwr.error || configsSwr.error) {
    return (
      <div className="p-4 text-red-400">
        Failed to load app-config: {(providersSwr.error ?? configsSwr.error)?.toString()}
      </div>
    );
  }
  if (!providersSwr.data || !configsSwr.data) {
    return <div className="p-4 opacity-70">Loading…</div>;
  }

  return (
    <div className="flex flex-col gap-[20px]">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-[20px] font-bold">Platform Integrations <span className="text-[12px] opacity-50 font-normal">(operator-only)</span></h2>
          <p className="text-[14px] opacity-70">
            Your platform-level credentials. Customers in any workspace will use these
            transparently when they connect their accounts. Stored encrypted with AES-256-GCM;
            never visible to anyone but you, never sent back to the browser.
          </p>
        </div>
        <ScopeToggle scope={scope} onChange={setScope} />
      </div>

      {readinessSwr.data && (
        <div className="border border-tableBorder rounded-[8px] p-[14px] bg-newBgColorInner/40">
          <div className="text-[13px] font-bold mb-[8px]">Platform Readiness</div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-[6px] text-[12px]">
            {readinessSwr.data.map((r) => (
              <div key={r.id} className="flex items-center gap-[8px]">
                <span className={`inline-block w-[10px] h-[10px] rounded-full ${r.ready ? 'bg-green-500' : 'bg-red-500/70'}`} />
                <span className="font-mono">{r.label}</span>
                <span className="opacity-60">
                  {r.setKeys.length}/{r.requiredKeys.length} keys set
                </span>
              </div>
            ))}
          </div>
          <p className="text-[11px] opacity-50 mt-[6px]">
            ⚠ After saving keys, restart the backend so platform providers re-hydrate process.env.
          </p>
        </div>
      )}

      <div className="grid grid-cols-1 gap-[16px]">
        {providersSwr.data.map((p) => (
          <ProviderCard
            key={p.id}
            provider={p}
            scope={scope}
            rowByKey={rowByKey}
            onSaved={() => configsSwr.mutate()}
            toast={toast}
            fetch={fetch}
          />
        ))}
      </div>
    </div>
  );
};

// ---- Scope toggle (ORG default; admins can switch to GLOBAL) -----------------------------

const ScopeToggle: React.FC<{ scope: Scope; onChange: (s: Scope) => void }> = ({
  scope,
  onChange,
}) => (
  <div className="flex items-center gap-[8px] text-[13px]">
    <span className="opacity-70">Scope:</span>
    {(['ORGANIZATION', 'GLOBAL'] as Scope[]).map((s) => (
      <button
        key={s}
        onClick={() => onChange(s)}
        className={`px-[10px] py-[4px] rounded-[6px] border ${
          scope === s
            ? 'bg-newButtonColor border-newButtonColor text-white'
            : 'border-tableBorder opacity-70 hover:opacity-100'
        }`}
      >
        {s === 'ORGANIZATION' ? 'This workspace' : 'Platform-wide'}
      </button>
    ))}
  </div>
);

// ---- One card per provider --------------------------------------------------------------

const ProviderCard: React.FC<{
  provider: ProviderMeta;
  scope: Scope;
  rowByKey: Map<string, ConfigRow>;
  onSaved: () => void;
  toast: ReturnType<typeof useToaster>;
  fetch: ReturnType<typeof useFetch>;
}> = ({ provider, scope, rowByKey, onSaved, toast, fetch }) => {
  const display = PROVIDER_DISPLAY[provider.id] ?? {
    label: provider.id,
    blurb: '',
  };
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<TestResult | null>(null);

  const allSet = provider.keys.every((k) => rowByKey.has(k));
  const someSet = provider.keys.some((k) => rowByKey.has(k));

  const status: { color: string; label: string } = testResult
    ? testResult.ok
      ? { color: 'bg-green-500', label: 'Connected' }
      : { color: 'bg-red-500', label: 'Failed' }
    : allSet
      ? { color: 'bg-green-500/70', label: 'Set' }
      : someSet
        ? { color: 'bg-yellow-500/70', label: 'Partial' }
        : { color: 'bg-gray-500/60', label: 'Not set' };

  const save = useCallback(async () => {
    const entries = Object.entries(drafts).filter(([, v]) => v.trim().length > 0);
    if (!entries.length) {
      toast.show('Nothing to save — fill in at least one field', 'warning');
      return;
    }
    setSaving(true);
    try {
      for (const [key, value] of entries) {
        const r = await fetch('/app-config/', {
          method: 'POST',
          body: JSON.stringify({ key, value, scope }),
        });
        if (!r.ok) {
          const txt = await r.text();
          throw new Error(`${key}: HTTP ${r.status} ${txt.slice(0, 120)}`);
        }
      }
      toast.show(`Saved ${entries.length} key(s) for ${display.label}`, 'success');
      setDrafts({});
      setTestResult(null);
      onSaved();
    } catch (e: any) {
      toast.show(e?.message ?? 'Save failed', 'warning');
    } finally {
      setSaving(false);
    }
  }, [drafts, scope, fetch, display.label, toast, onSaved]);

  const test = useCallback(async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const r = await fetch(`/app-config/test/${provider.id}`, {
        method: 'POST',
        body: JSON.stringify({ scope }),
      });
      const result: TestResult = r.ok
        ? await r.json()
        : { ok: false, detail: `HTTP ${r.status}` };
      setTestResult(result);
      toast.show(
        result.ok
          ? `${display.label}: ${result.detail ?? 'OK'}`
          : `${display.label} failed: ${result.detail ?? 'unknown error'}`,
        result.ok ? 'success' : 'warning'
      );
    } catch (e: any) {
      const detail = e?.message ?? 'request failed';
      setTestResult({ ok: false, detail });
      toast.show(`Test failed: ${detail}`, 'warning');
    } finally {
      setTesting(false);
    }
  }, [provider.id, scope, fetch, display.label, toast]);

  return (
    <div className="border border-tableBorder rounded-[8px] p-[16px] bg-sixth/40">
      <div className="flex items-start justify-between gap-[12px]">
        <div>
          <div className="flex items-center gap-[8px]">
            <h3 className="text-[16px] font-bold">{display.label}</h3>
            <span
              className={`text-[11px] px-[8px] py-[2px] rounded-full text-white ${status.color}`}
            >
              {status.label}
            </span>
          </div>
          {display.blurb && (
            <p className="text-[12px] opacity-70 mt-[2px]">{display.blurb}</p>
          )}
        </div>
        <div className="flex gap-[8px]">
          <Button onClick={test} loading={testing} secondary>
            Test connection
          </Button>
          <Button onClick={save} loading={saving}>
            Save
          </Button>
        </div>
      </div>

      <div className="mt-[12px] grid grid-cols-1 md:grid-cols-2 gap-[12px]">
        {provider.keys.map((key) => {
          const existing = rowByKey.get(key);
          return (
            <ConfigField
              key={key}
              configKey={key}
              hint={existing?.hint ?? null}
              draft={drafts[key] ?? ''}
              onChange={(v) => setDrafts((d) => ({ ...d, [key]: v }))}
            />
          );
        })}
      </div>

      {testResult && !testResult.ok && testResult.detail && (
        <div className="mt-[10px] text-[12px] text-red-400">
          ⚠ {testResult.detail}
        </div>
      )}
    </div>
  );
};

// ---- Single masked input -----------------------------------------------------------------

const ConfigField: React.FC<{
  configKey: string;
  hint: string | null;
  draft: string;
  onChange: (v: string) => void;
}> = ({ configKey, hint, draft, onChange }) => {
  return (
    <div className="flex flex-col gap-[4px]">
      <Input
        disableForm
        label={configKey}
        // The shared Input wraps an <input type=text> by default; we want password-style.
        // Type prop is forwarded by the underlying form element.
        // @ts-ignore — Input.tsx accepts arbitrary HTMLInputElement props.
        type="password"
        autoComplete="new-password"
        placeholder={hint ? hint : 'not set — paste value to add'}
        value={draft}
        onChange={(e: any) => onChange(e?.target?.value ?? '')}
        name={configKey}
      />
    </div>
  );
};
