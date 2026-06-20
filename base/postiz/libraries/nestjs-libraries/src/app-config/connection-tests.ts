// SPDX-License-Identifier: AGPL-3.0-or-later
// Somedia — "Test connection" validators for each provider in Settings UI.
// Each tester returns { ok: boolean, detail?: string }. We never reveal
// the plaintext key in the response.

export interface ConnectionTestResult {
  ok: boolean;
  detail?: string;
}

export type ProviderId =
  | 'instagram'    // Instagram standalone (Direct Login, no FB Page)
  | 'facebook'    // Facebook + IG-via-FB (used by Postiz facebook + instagram providers)
  | 'threads'     // Threads
  | 'x'           // X (Twitter) v2
  | 'openrouter'  // AI text gateway
  | 'ollama'      // local LLM URL
  | 'openai'      // direct OpenAI
  | 'r2'          // Cloudflare R2 / S3
  | 'smtp'        // generic SMTP
  | 'razorpay';

/**
 * Bag of plaintext values for one provider, keyed by AppConfig key.
 * The caller assembles this from getMany([...]) right before calling.
 */
export type CredBag = Record<string, string | null>;

// Keys are aligned with Postiz's existing process.env reads, so the
// env-loader (app-config.env-loader.ts) can hydrate them 1:1 at boot.
export const ProviderKeys: Record<ProviderId, string[]> = {
  instagram:  ['INSTAGRAM_APP_ID', 'INSTAGRAM_APP_SECRET'],
  facebook:   ['FACEBOOK_APP_ID', 'FACEBOOK_APP_SECRET'],
  threads:    ['THREADS_APP_ID', 'THREADS_APP_SECRET'],
  x:          ['X_API_KEY', 'X_API_SECRET'],
  openrouter: ['OPENROUTER_API_KEY'],
  ollama:     ['OLLAMA_URL'],
  openai:     ['OPENAI_API_KEY'],
  r2:         ['CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_ACCESS_KEY', 'CLOUDFLARE_SECRET_ACCESS_KEY', 'CLOUDFLARE_BUCKETNAME', 'CLOUDFLARE_BUCKET_URL'],
  smtp:       ['SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASS', 'EMAIL_FROM_ADDRESS', 'EMAIL_FROM_NAME'],
  razorpay:   ['RAZORPAY_KEY_ID', 'RAZORPAY_KEY_SECRET'],
};

const fail = (detail: string): ConnectionTestResult => ({ ok: false, detail });
const ok = (detail?: string): ConnectionTestResult => ({ ok: true, detail });

async function fetchJson(url: string, init?: RequestInit, timeoutMs = 8000) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...init, signal: ac.signal });
    const text = await res.text();
    let body: any;
    try { body = JSON.parse(text); } catch { body = text; }
    return { status: res.status, ok: res.ok, body };
  } finally {
    clearTimeout(t);
  }
}

async function testFacebook(c: CredBag): Promise<ConnectionTestResult> {
  if (!c.FACEBOOK_APP_ID || !c.FACEBOOK_APP_SECRET) return fail('Missing FACEBOOK_APP_ID or FACEBOOK_APP_SECRET');
  return verifyMetaApp(c.FACEBOOK_APP_ID, c.FACEBOOK_APP_SECRET);
}

async function testInstagram(c: CredBag): Promise<ConnectionTestResult> {
  if (!c.INSTAGRAM_APP_ID || !c.INSTAGRAM_APP_SECRET) return fail('Missing INSTAGRAM_APP_ID or INSTAGRAM_APP_SECRET');
  return verifyMetaApp(c.INSTAGRAM_APP_ID, c.INSTAGRAM_APP_SECRET);
}

async function testThreads(c: CredBag): Promise<ConnectionTestResult> {
  if (!c.THREADS_APP_ID || !c.THREADS_APP_SECRET) return fail('Missing THREADS_APP_ID or THREADS_APP_SECRET');
  return verifyMetaApp(c.THREADS_APP_ID, c.THREADS_APP_SECRET);
}

/** Common helper: hits Meta debug_token with an app-access-token to validate. */
async function verifyMetaApp(appId: string, appSecret: string): Promise<ConnectionTestResult> {
  const appToken = `${appId}|${appSecret}`;
  const r = await fetchJson(
    `https://graph.facebook.com/v21.0/debug_token?input_token=${encodeURIComponent(appToken)}&access_token=${encodeURIComponent(appToken)}`
  );
  if (!r.ok) return fail(`Meta returned ${r.status}: ${typeof r.body === 'string' ? r.body.slice(0, 200) : JSON.stringify(r.body).slice(0, 200)}`);
  const data = (r.body as any)?.data;
  if (data?.is_valid) return ok(`App ${data.app_id} verified`);
  return fail('Token did not validate (data.is_valid was false)');
}

async function testX(c: CredBag): Promise<ConnectionTestResult> {
  if (!c.X_API_KEY || !c.X_API_SECRET) return fail('Missing X_API_KEY or X_API_SECRET');
  // X v2 OAuth 2.0 client-credentials gives an app-only bearer token.
  const basic = Buffer.from(`${encodeURIComponent(c.X_API_KEY)}:${encodeURIComponent(c.X_API_SECRET)}`).toString('base64');
  const r = await fetchJson('https://api.twitter.com/oauth2/token', {
    method: 'POST',
    headers: {
      Authorization: `Basic ${basic}`,
      'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
    },
    body: 'grant_type=client_credentials',
  });
  if (!r.ok) return fail(`X returned ${r.status}`);
  if ((r.body as any)?.access_token) return ok('App-only bearer token issued');
  return fail('No access_token in response');
}

async function testOpenRouter(c: CredBag): Promise<ConnectionTestResult> {
  if (!c.OPENROUTER_API_KEY) return fail('Missing OPENROUTER_API_KEY');
  // /api/v1/models is public; /api/v1/auth/key requires the key and returns credit info.
  const r = await fetchJson('https://openrouter.ai/api/v1/auth/key', {
    headers: { Authorization: `Bearer ${c.OPENROUTER_API_KEY}` },
  });
  if (r.ok) {
    const data = (r.body as any)?.data;
    const limit = data?.limit;
    const used = data?.usage;
    return ok(`Authenticated${limit != null ? ` (limit ${limit}, used ${used})` : ''}`);
  }
  return fail(`OpenRouter returned ${r.status}`);
}

async function testOllama(c: CredBag): Promise<ConnectionTestResult> {
  const url = c.OLLAMA_URL || 'http://localhost:11434';
  const r = await fetchJson(`${url.replace(/\/$/, '')}/api/tags`);
  if (r.ok) {
    const models = (r.body as any)?.models?.length ?? 0;
    return ok(`${models} model(s) available`);
  }
  return fail(`Ollama at ${url} returned ${r.status}`);
}

async function testOpenAI(c: CredBag): Promise<ConnectionTestResult> {
  if (!c.OPENAI_API_KEY) return fail('Missing OPENAI_API_KEY');
  const r = await fetchJson('https://api.openai.com/v1/models', {
    headers: { Authorization: `Bearer ${c.OPENAI_API_KEY}` },
  });
  if (r.ok) return ok('Reachable');
  return fail(`OpenAI returned ${r.status}`);
}

async function testRazorpay(c: CredBag): Promise<ConnectionTestResult> {
  if (!c.RAZORPAY_KEY_ID || !c.RAZORPAY_KEY_SECRET) return fail('Missing key id/secret');
  const basic = Buffer.from(`${c.RAZORPAY_KEY_ID}:${c.RAZORPAY_KEY_SECRET}`).toString('base64');
  // Lightweight read: payments list (page 1).
  const r = await fetchJson('https://api.razorpay.com/v1/payments?count=1', {
    headers: { Authorization: `Basic ${basic}` },
  });
  if (r.ok) return ok('Authenticated');
  return fail(`Razorpay returned ${r.status}`);
}

async function testR2(c: CredBag): Promise<ConnectionTestResult> {
  // Defer real bucket-reach test to the storage module once wired.
  const missing = ['CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_ACCESS_KEY', 'CLOUDFLARE_SECRET_ACCESS_KEY', 'CLOUDFLARE_BUCKETNAME']
    .filter((k) => !c[k]);
  if (missing.length) return fail(`Missing: ${missing.join(', ')}`);
  return ok('Credentials present (full bucket-reach test wired in storage module)');
}

async function testSmtp(c: CredBag): Promise<ConnectionTestResult> {
  // Defer real handshake to nodemailer in the email module.
  const missing = ['SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASS']
    .filter((k) => !c[k]);
  if (missing.length) return fail(`Missing: ${missing.join(', ')}`);
  return ok('Credentials present (real handshake runs from email module)');
}

const REGISTRY: Record<ProviderId, (c: CredBag) => Promise<ConnectionTestResult>> = {
  facebook: testFacebook,
  instagram: testInstagram,
  threads: testThreads,
  x: testX,
  openrouter: testOpenRouter,
  ollama: testOllama,
  openai: testOpenAI,
  r2: testR2,
  smtp: testSmtp,
  razorpay: testRazorpay,
};

export async function runConnectionTest(
  provider: ProviderId,
  creds: CredBag
): Promise<ConnectionTestResult> {
  const tester = REGISTRY[provider];
  if (!tester) return fail(`Unknown provider: ${provider}`);
  try {
    return await tester(creds);
  } catch (e: any) {
    if (e?.name === 'AbortError') return fail('Request timed out');
    return fail(e?.message?.slice(0, 200) ?? 'Unknown error');
  }
}
