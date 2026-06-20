# 📷 Phase 2 — Connect + Post (Instagram first)

Status: **Code-complete, blocked on Meta App credentials.**

## Strategy: extend, don't rewrite

Postiz already ships robust providers for Instagram (standalone + via-FB), Threads, Facebook, X, and 26 other platforms in `libraries/nestjs-libraries/src/integrations/social/`. They handle:
- OAuth URL generation + state management (via Redis)
- Code → token exchange + long-lived token refresh
- Per-platform publish flows (IG: createMediaContainer → poll → publishMedia)
- Per-account rate limits + retry handling

What Postiz **didn't** have was a way to feed those providers their platform credentials without baking them into `process.env`. That gap is what our **AppConfig + EnvLoader** closes — and that means Phase 2 is mostly a wiring + readiness story, not a code-from-scratch story.

## What this slice ships

### 1. `AppConfigEnvLoader` — boot-time env hydration
`libraries/nestjs-libraries/src/app-config/app-config.env-loader.ts`

Implements `OnModuleInit`. On every backend boot:
- Reads all `GLOBAL`-scoped rows from `AppConfig`.
- Decrypts each with `MASTER_ENCRYPTION_KEY` (AES-256-GCM).
- Sets them on `process.env` — but only if the slot is currently empty/unset.
- Logs `Hydrated N env var(s) from AppConfig`.
- Operator overrides via `.env` / k8s secrets always win (zero-config drift).

This is the bridge that lets Postiz's existing providers see `process.env.FACEBOOK_APP_ID` and friends without touching their code.

**Tradeoff:** UI changes to keys take effect on next backend restart. Acceptable for platform credentials, which change rarely. If we later need hot reload for some keys, we'll wrap them in a runtime getter.

### 2. Aligned key names with Postiz env vars
`libraries/nestjs-libraries/src/app-config/connection-tests.ts` — provider list now uses the exact env var names Postiz reads: `INSTAGRAM_APP_ID`, `FACEBOOK_APP_ID`, `THREADS_APP_ID`, `X_API_KEY`, `CLOUDFLARE_*`, etc.

The single Meta provider was split into three (Instagram standalone, Facebook + IG-via-FB, Threads) since each uses its own Meta-app pair in the OAuth flow. All three share the same `verifyMetaApp(appId, appSecret)` helper that hits Meta's `debug_token` endpoint to validate.

### 3. `PlatformReadiness` API + UI banner
`apps/backend/src/api/routes/platform-readiness.controller.ts` — `GET /platform-readiness/` (super-admin only) returns:
```json
[
  {
    "id": "instagram-standalone",
    "label": "Instagram (Direct Login)",
    "requiredKeys": ["INSTAGRAM_APP_ID", "INSTAGRAM_APP_SECRET"],
    "setKeys": [],
    "ready": false
  },
  ...
]
```

The frontend Settings → Integrations page now shows a small **Platform Readiness** banner with a green/red dot per platform.

### 4. Operator-only gating (the layered config principle)
- Settings → Integrations tab is hidden unless `user.isSuperAdmin === true`.
- Backend rejects GLOBAL writes with 403 for non-super-admins (defense in depth).
- See `docs/ROLES_AND_CONFIG_LAYERS.md` for the full role/scope matrix.

## Acceptance test results (live, with mock keys)

```
✅ POST /app-config/  scope=GLOBAL  key=FACEBOOK_APP_ID    → saved encrypted
✅ POST /app-config/  scope=GLOBAL  key=FACEBOOK_APP_SECRET → saved encrypted
✅ Backend restart → "Hydrated 2 env var(s) from AppConfig"
✅ GET  /platform-readiness/ → Facebook + IG-via-FB show ready:true
✅ Other platforms (IG-standalone, Threads, X) show ready:false correctly
```

## What's blocked on you (operator)

This phase **cannot be E2E-tested without real Meta keys**, because Meta's OAuth handshake validates the app_id/secret against their servers. Here's the playbook:

### A. Meta paperwork (the long pole — start now if you haven't)

1. https://developers.facebook.com → log in / create developer account.
2. **Business Verification** — must complete first; takes 2–7 days. Without this, App Review is blocked.
3. Create a **new App** → type **Business**.
4. Add use-cases:
   - **Instagram** (with `instagram_business_basic`, `instagram_content_publish`)
   - **Threads** (with `threads_basic`, `threads_content_publish`)
   - Facebook Login → keep enabled
5. **OAuth redirect URIs** to add (under each use-case → permissions → settings):
   - `http://localhost:3000/integrations/social/instagram` (dev)
   - `http://localhost:3000/integrations/social/threads` (dev)
   - `http://localhost:3000/integrations/social/facebook` (dev)
   - + your production domain equivalents later
6. Convert the IG account you'll test with to **Business** or **Creator** (in IG mobile app → Settings → Account type).
7. Note: in **Dev mode**, only your own/test accounts work. To take other people's accounts, you need **App Review / Advanced Access** — submit when Phase 6 lands.

### B. Once you have App ID + App Secret

```
1. Open Settings → Integrations (you must be super-admin)
2. Locate the Facebook card → enter FACEBOOK_APP_ID + FACEBOOK_APP_SECRET → Save → Test
3. Same for Instagram (standalone), Threads
4. Restart the backend (Ctrl-C in terminal, then `pnpm dev-backend`)
5. Look for log line: "Hydrated N env var(s) from AppConfig"
6. Now any customer (including yourself) can click "Connect" on the Instagram card in /launches
7. OAuth completes → token saved encrypted in social_accounts.token
8. Compose a test post → publish → verify it lands on the IG account
```

### C. The publish flow (for reference — already in Postiz)

```
1. Compose page → write caption + upload image
2. Image uploaded to local /uploads (or Cloudflare R2 once you wire it)
3. Click Publish → backend enqueues a job per selected account
4. Worker calls integration.provider.post(token, body):
   IG flow:
     a. POST /{ig-user-id}/media           → returns { id: containerId }
     b. GET  /{containerId}?fields=status_code  (poll until "FINISHED")
     c. POST /{ig-user-id}/media_publish  → returns external post id
5. post_target row updated with publishedAt + externalPostId
```

## Phase 2 acceptance per spec D2

| Spec criterion | Status |
| --- | --- |
| 🎯 Connect 1 IG account via OAuth + publish 1 manual post | code path ready, blocked on Meta keys |
| 🔗 Meta keys come from AppConfig wizard | ✅ done |
| 🏗️ `startOAuth` / `oauthCallback` / `refreshToken` | ✅ inherited from Postiz IG provider |
| 🏗️ `createMediaContainer → pollStatus → publishMedia` | ✅ inherited from Postiz IG provider |
| 🏗️ Public media URL via storage | ✅ Postiz uses local /uploads in dev, R2/S3 in prod |
| 🖥️ Accounts page → "Connect Instagram" button | ✅ already in Postiz UI (`/launches`) |
| 🖥️ Compose: caption + image + "Post now" | ✅ already in Postiz UI |
| ⚡ Publish status over WebSocket | ✅ Postiz uses real-time updates already |
| 🤖 AI-editor prompt fulfilled | ✅ via existing IG provider flow |
| ✅ Test: photo lives on IG | ⏳ blocked on real keys |
| 🧑‍💻 Operator: Meta App + IG Business + redirect URIs | ⏳ your action |

## Why we don't need to write a new IG provider

Looking at `instagram.provider.ts` (1084 lines) and `instagram.standalone.provider.ts`, they already implement exactly the spec D2 flow: OAuth start, callback, token refresh, single-media + carousel publish via the container/poll/publish pattern, with retry on rate limits. Reimplementing this would:
- Cost 2–3 weeks
- Re-introduce subtle Meta API quirks (e.g. the 30s wait after container creation)
- Not gain us anything because the Anti-Ban Engine (Phase 4) is what differentiates us, not the provider code

So we treat existing providers as **stable infrastructure** and add value on top: `AppConfig` (this phase) and the Anti-Ban pipeline (Phase 4).

## ➡️ Next

While Meta paperwork bakes:
- **Phase 3 — AI Content Engine** (LangGraph idea→hook→caption→image→QA pipeline). This needs an OpenRouter key, no Meta dependencies.
- Once Meta keys arrive: do the Phase 2 acceptance test end-to-end.
- Then **Phase 4 — Scheduling + Anti-Ban Engine** (the real moat).
