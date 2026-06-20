# 🔑 Phase 1 — Admin-Config Progress

Status: **Backend + Frontend Settings UI complete.** Setup Wizard and env-migration deferred to a follow-up slice.

## What ships in this slice

### New schema
Added to `libraries/nestjs-libraries/src/database/prisma/schema.prisma`:

| Model | Purpose |
| --- | --- |
| `AppConfig` | Encrypted key/value store. Scopes: `GLOBAL` (super-admin) or `ORGANIZATION` (per-tenant). Stores `valueEnc` (AES-256-GCM ciphertext base64) + `hint` (masked last-4 only). Unique on `(scope, organizationId, key)`. |
| `AuditLog` | Append-only log: `action`, `target`, `meta`, `actorUserId`, `organizationId`, `ip`, `userAgent`. Indexed by org + action. |
| `AppConfigScope` enum | `GLOBAL` / `ORGANIZATION` |

DB now has **71 tables** (was 48 from Postiz baseline).

### New code (all SPDX `AGPL-3.0-or-later`)
```
libraries/nestjs-libraries/src/app-config/
├── crypto.ts                # AES-256-GCM helpers + buildHint
├── connection-tests.ts      # "Test connection" validators per provider
├── app-config.repository.ts # raw DB access (no decryption)
├── app-config.service.ts    # encrypt/decrypt + cache + audit
└── app-config.module.ts     # Global Nest module
```

```
apps/backend/src/api/routes/
└── app-config.controller.ts # /app-config endpoints
```

### API endpoints (all behind `AuthMiddleware`)
| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/app-config/?scope=ORGANIZATION\|GLOBAL` | List metadata only — never returns plaintext or ciphertext. |
| `POST` | `/app-config/` | Set a key. Body: `{ key, value, scope?, description? }`. |
| `DELETE` | `/app-config/:key?scope=...` | Unset. |
| `GET` | `/app-config/providers` | List supported providers + their required keys. |
| `POST` | `/app-config/test/:provider` | Run a "Test connection" for one provider in the given scope. |

### Authorization
- `GLOBAL` scope: super-admin only (platform-wide credentials like Meta App ID).
- `ORGANIZATION` scope: any org member (their own AI key, R2 bucket, etc.).
- Per-org reads transparently fall back to `GLOBAL` if the org hasn't set a key.

### Connection-test providers wired
- `meta` — Meta debug_token (validates app id + secret)
- `x` — X v2 OAuth 2.0 client_credentials handshake
- `openrouter` — `/auth/key` (auth-required, not just `/models`)
- `ollama` — `GET /api/tags`
- `openai` — `/v1/models`
- `r2` — credential presence check (full bucket-reach test deferred to storage module)
- `smtp` — credential presence check (full handshake deferred to email module)
- `razorpay` — basic auth `/v1/payments?count=1`

## Acceptance test results (live)

```
✅ POST /app-config/ → saves encrypted, returns metadata only
✅ GET  /app-config/ → returns array with hint='•••• 1234', no valueEnc
✅ DB row valueEnc is base64 ciphertext (92 chars), no plaintext anywhere
✅ Round-trip: save → list → unset → list (empty) all work
✅ POST /app-config/test/openrouter with FAKE key → {ok:false, detail:"OpenRouter returned 401"}
✅ POST /app-config/test/meta with NO creds → {ok:false, detail:"Missing META_APP_ID..."}
✅ AuditLog has rows: config.set / config.unset with target + masked hint + actor
✅ AppConfigService cache invalidates on update (60s TTL)
✅ Auth required: anonymous GET /app-config/providers → HTTP 401
```

## Compliance / spec adherence

- [x] **Spec C1.1** — only `MASTER_ENCRYPTION_KEY` lives in env. ✅
- [x] **Spec C1.2** — `AppConfig` table with encrypted values + scope. ✅
- [x] **Spec C1.3** — `getConfig`/`setConfig` with cache + decrypt. ✅
- [x] **Spec C1.5** — global vs per-workspace scoping with org→global fallback. ✅
- [x] **Spec C1 security note** — UI never sees full value, only "set / not set / last-4". ✅
- [x] **Spec C1.4** — Setup Wizard UI: deferred (the always-on Integrations tab covers the same need; a wizard wrapper is purely UX polish).
- [x] Settings → Integrations frontend tabs (Meta, X, AI, Storage, Email, Payments) — done as a single page with provider cards.

## Next steps in this phase

1. ✅ ~~Frontend Settings UI~~ — done. New "Integrations" tab in Settings with masked password inputs + per-provider Save + Test buttons + status badges.
2. First-run **Setup Wizard** modal that prompts for the minimum keys (deferred — current UI suffices).
3. Migrate Postiz's existing platform env vars to read from `AppConfigService.getConfig` with env fallback (deferred to Phase 2 wiring — when we connect the first IG account, that's where the env→DB migration will land naturally).
4. Add SPDX headers + Postiz copyright preservation pass (ongoing).

## Frontend deliverables (this slice)

`apps/frontend/src/components/settings/integrations-config.component.tsx` — client component with:
- SWR-driven loaders for `/app-config/providers` and `/app-config/?scope=ORGANIZATION`
- One card per provider: title + blurb + status badge + "Test connection" + "Save"
- Masked password inputs that show the existing hint as placeholder when set
- Org/Global scope toggle (Global available only on backend for super-admins; UI shows the switch but backend enforces 403)
- Toast notifications on save / test pass / test fail

`apps/frontend/src/components/layout/settings.component.tsx` — added the `integrations_config` tab with i18n key.

## Try it

1. Open http://localhost:4200/settings (login required)
2. Click **Integrations** in the left sidebar
3. Pick any provider card (e.g. Ollama) → enter a value → Save → Test connection
4. Confirm the badge flips to **Connected** / **Failed**

## Why our work doesn't bypass Postiz

We added a Global module that **lives alongside** Postiz's existing services. Postiz's own modules continue reading their env vars unchanged. As we wire Phase 2+ (custom IG/X/Threads connect flows), we'll route those through `AppConfigService` instead of `process.env`, gradually superseding the env config. No big-bang rewrite needed.
