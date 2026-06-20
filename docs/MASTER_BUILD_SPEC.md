# 🛠️ Multi-Account AI Social Panel — Master Build Spec (v1)

> **Single source of truth.** Any AI code editor (Cursor / Windsurf / Claude Code / Codex) can follow this document phase-by-phase to build the entire panel without repeated prompting. Each phase documents: what to build, architecture, link to the previous phase, functions, UI, real-service connections, live/realtime behavior, code reference, and "what you (the operator) must do afterwards" (3rd-party accounts/links).

## 🧭 Design Principles (always enforced across the whole document)

1. **Ban-proof** — anti-ban logic built in.
2. **Secure** — encryption + multi-tenant isolation.
3. **Fully working** — every phase ships with an acceptance test.
4. **Scalable** — queue + per-account isolation.

> **Config principle:** All config/keys are entered through the admin panel. The operator keeps **only one master secret** in the environment; everything else is entered via the UI.

---

## Table of Contents

- **Part A — Non-technical (business + legal + setup)**
  - A1. Project in one line
  - A2. Scope — what's built, what's NOT
  - A3. Business / cost reality (2026)
  - A4. Operator checklist (high-level)
- **Part B — Technical foundation**
  - B1. High-level architecture
  - B2. Tech stack (reference implementation)
  - B3. Repo strategy — not from scratch, base + merge
- **Part C — Cross-cutting systems (apply across the whole panel)**
  - C1. Admin-panel config ("enter env via UI") 🔑
  - C2. Security architecture 🔒
  - C3. Anti-Ban Engine 🛡️ (most important)
  - C4. Database schema (full)
- **Part D — Phase-by-phase build plan (Phase 0 → 8)**
- **Part E — Reference appendices**
  - E1. Meta App Review / Advanced Access playbook
  - E2. Platform cheat-sheet (2026)
  - E3. Open-source building blocks
  - E4. Glossary

---

## Part A — Non-technical (business + legal + setup)

### A1. Project in one line

Manage multiple Instagram / Threads / X accounts from a single web panel: users connect their accounts via an invite link using OAuth (no repeat login) → AI generates hooks + captions + images → the system schedules and publishes with per-account safe variation → analytics appear in one place. Everything runs through **official APIs only** (no scraping, no bot-login).

### A2. Scope — what's built, what's NOT

| ✅ In scope (safe) | ❌ Out of scope (ban risk) |
| --- | --- |
| Connect accounts via OAuth (no repeat login) | Auto-like / auto-follow / mass-DM bots |
| Generate AI content (hooks, captions, images) | Fake engagement / buying followers |
| Schedule + publish (per-account variation) | Identical content blasted to 100 accounts |
| Analytics / insights dashboard | Scraping non-owned data |
| Team + invite onboarding | Posting without user consent |

### A3. Business / cost reality (2026)

> 💸 **X (Twitter) API is now pay-per-use** (default from Feb 2026). Free/Basic/Pro tiers are closed for new developers. Charges: ~**$0.015 per post**, **link posts ~$0.20 per post** (very expensive!), reads ~**$0.005**. Implication: heavily **avoid/carefully price** link-posts on X. **IG + Threads are currently free** (rate limits only). Build the pricing model around this reality.

### A4. Operator checklist (high-level — what you need)

- [ ] Meta Developer account + **Business Verification** (takes 2–7 days — start early)
- [ ] Meta App (Instagram + Threads use-cases) → **App Review / Advanced Access** (required for other people's accounts)
- [ ] X Developer account + pay-per-use credits (if X is needed)
- [ ] AI provider key (OpenRouter) **or** self-hosted GPU (Ollama/vLLM + ComfyUI)
- [ ] Postgres + Redis (Supabase + Upstash/Redis) + object storage (S3/Supabase Storage)
- [ ] Domain + HTTPS (mandatory for OAuth redirect + public media URLs)
- [ ] Payment gateway (Razorpay/Cashfree) if selling as SaaS

> Exact "when to do what" is in the **"🧑‍💻 What you must do"** box at the end of each phase.

---

## Part B — Technical foundation

### B1. High-level architecture

```mermaid
flowchart TD
	subgraph Client
		UI["Admin Panel + Dashboard<br>(Next.js / React)"]
	end
	subgraph Backend
		API["API (NestJS)"]
		Q["BullMQ Queue (Redis)"]
		W["Workers"]
		CFG["Config/Secrets Service<br>(admin-entered, encrypted)"]
	end
	subgraph Data
		DB[("PostgreSQL + Prisma")]
		VAULT[("Encrypted Token Vault")]
		OBJ[("Object Storage / CDN")]
	end
	subgraph AI
		ORCH["AI Orchestrator (LangGraph)"]
		LLM["LLM (OpenRouter / Llama)"]
		IMG["Image (Flux / SDXL / ComfyUI)"]
	end
	subgraph Safety
		AB["Anti-Ban Engine<br>variation + jitter + limits"]
	end
	subgraph Platforms
		IG["Instagram Graph API"]
		TH["Threads API"]
		X["X API v2"]
	end
	UI -->|REST/WS| API
	API --> DB
	API --> CFG
	CFG --> VAULT
	API --> Q --> W
	W --> ORCH --> LLM
	ORCH --> IMG
	IMG --> OBJ
	W --> AB --> IG
	AB --> TH
	AB --> X
	W --> VAULT
	IG -.insights.-> W
	TH -.insights.-> W
	X -.insights.-> W
```

### B2. Tech stack (reference implementation)

| Layer | Choice | Why |
| --- | --- | --- |
| Monorepo | NX / Turborepo | web + api + workers in one repo |
| Web | Next.js (React) + Tailwind + shadcn/ui | dashboard + admin |
| API | NestJS (Node) | modular, Postiz-compatible |
| DB / ORM | PostgreSQL + Prisma (Supabase) | RLS isolation |
| Queue | BullMQ + Redis | schedule, retry, jitter |
| AI text | OpenRouter / Ollama / vLLM | cost-aware routing |
| AI image | Flux / SDXL via ComfyUI / fal.ai | visuals |
| AI orchestration | LangGraph / CrewAI | multi-agent pipeline |
| Storage | S3 / Supabase Storage + CDN | public media URLs |
| Auth | Better-Auth / Lucia / NextAuth | app login + OAuth |
| Secrets | Admin-config + KMS/libsodium | UI-entered keys |
| Payments | Razorpay / Cashfree | India-friendly |
| Deploy | Docker + Railway/Render/GCP | scalable |

### B3. Repo strategy — not from scratch, base + merge

> ⭐ **Base = Postiz** (`gitroom/postiz-app`). Same stack (NX + Next.js + NestJS + Prisma + Redis), and scheduling + multi-account + AI editor + team-invite already exist. You merge **4 custom modules** on top: AI engine, multi-tenant invite, anti-ban layer, admin-config.

> ⚖️ **Verify the license first!** Postiz has been reported under both Apache-2.0 and AGPL-3.0 across versions. Read the `LICENSE` file of the exact commit you fork. If it's AGPL → selling as SaaS may trigger a source-share obligation (or you need a commercial license). This is critical for both legal and business reasons.

```mermaid
flowchart LR
	B["Postiz (base)"] --> M1["+ AI Engine"]
	B --> M2["+ Multi-tenant / Invite"]
	B --> M3["+ Anti-Ban layer"]
	B --> M4["+ Admin-Config (env via UI)"]
	M1 --> OUT["Your Panel"]
	M2 --> OUT
	M3 --> OUT
	M4 --> OUT
```

---

## Part C — Cross-cutting systems (apply across the whole panel)

### C1. Admin-panel config ("enter env via UI") 🔑

> 🗝️ **Goal:** The operator should never edit `.env` files. All keys (Meta App ID/secret, X keys, AI keys, SMTP, payment keys) are entered via **Admin → Settings → Integrations** UI, stored **encrypted** in the DB, and decrypted at runtime.

**Design:**

1. Only one bootstrap secret in env: `MASTER_ENCRYPTION_KEY` (32-byte). Everything else lives in the DB.
2. Table `app_config (key, value_encrypted, scope, updated_by)`. Values encrypted with libsodium / AES-256-GCM.
3. **Settings Service:** `getConfig(key)` → cache + decrypt; `setConfig(key, value)` → encrypt + audit log.
4. **Setup Wizard UI:** on first run, asks the operator for keys step-by-step + a **"Test connection"** button (validates each key).
5. **Per-scope:** global keys (platform app credentials) vs per-workspace keys (e.g. a tenant's own AI key).

```ts
// Config service (concept)
async function getConfig(key: string): Promise<string> {
  const row = await db.appConfig.findUnique({ where: { key } });
  if (!row) throw new Error(`Missing config: ${key}`);
  return decrypt(row.valueEncrypted, process.env.MASTER_ENCRYPTION_KEY!);
}
```

> ⚠️ **Security note:** OAuth app secrets and user tokens are the most sensitive. Never send them to the frontend, never write them to logs. In the UI, show only **"set / not set / last-4"** — never the full value.

### C2. Security architecture 🔒

- **Encryption at rest:** tokens + secrets AES-256-GCM (envelope encryption; ideally cloud KMS).
- **Encryption in transit:** HTTPS everywhere, HSTS.
- **Multi-tenant isolation:** every row carries `workspace_id`; Postgres Row-Level Security (RLS) policies (Supabase). Every query is tenant-scoped.
- **RBAC:** roles = owner / manager / member; least-privilege.
- **Auth hardening:** 2FA (TOTP), secure session cookies, rate-limited login.
- **Token lifecycle:** auto-refresh before expiry; on revoke → "reconnect needed" state.
- **Audit log:** who changed which config/post.
- **Secrets rotation:** documented master-key rotation procedure.

### C3. Anti-Ban Engine 🛡️ (most important)

> 🚨 **Core rule:** "Same content + same time, many accounts" = Meta's **Coordinated Inauthentic Behavior (CIB)** + spam detection trigger. Detection signals: **temporal clustering** (posting at once), **language similarity** (identical text), **network topology** (many accounts from one source). The engine breaks all three.

**The 6 modules:**

| Module | What it does | Which signal it breaks |
| --- | --- | --- |
| 1. Content Spinner | For each account, AI generates a different caption/hook + different image crop/variant | Language similarity |
| 2. Timing Jitter | Not at once — randomized gap (min–hours), per-account best-time | Temporal clustering |
| 3. Rate Governor | Enforce per-account + per-app API limits (IG 100/day, Threads 250/day, DM ~200/hr) | Throttle / flag |
| 4. Volume Ramp | Start slow on new accounts, gradually increase | Sudden-spike pattern |
| 5. Content-Rights Check | Is news/photo owned/licensed? Enforce source link + own commentary | Copyright / DMCA |
| 6. Account Health Monitor | Track error rate, shadowban signals, engagement drop; auto-pause on problems | Cascading bans |

```mermaid
flowchart TD
	P["Base Post + selected accounts"] --> S1["1. Spin: per-account variation"]
	S1 --> S5["5. Content-rights check"]
	S5 --> S3["3. Rate governor (limit ok?)"]
	S3 --> S2["2. Timing jitter (assign slot)"]
	S2 --> S4["4. Volume ramp gate"]
	S4 --> JOB["Per-account job → publish"]
	JOB --> S6["6. Health monitor (post-publish)"]
	S6 -->|anomaly| PAUSE["Auto-pause account"]
```

```ts
// Anti-ban: schedule with jitter + per-account variation (concept)
for (const account of selectedAccounts) {
  const variant = await spinContent(basePost, account);          // module 1
  assertContentRights(variant);                                   // module 5
  if (!rateGovernor.canPost(account)) { defer(account); continue } // module 3
  const slot = jitter(baseTime, account);                         // module 2
  if (!volumeRamp.allow(account, slot)) { reslot(account); continue } // module 4
  await queue.add('publish', { accountId: account.id, variant }, { delay: slot });
}
```

### C4. Database schema (full)

```sql
-- Tenancy & users
workspaces (id, owner_user_id, name, plan, created_at)
users (id, email, password_hash, twofa_secret, created_at)
memberships (id, workspace_id, user_id, role)         -- owner|manager|member
invites (id, workspace_id, token, email, role, status, expires_at, created_at)

-- Connected accounts & secrets
social_accounts (
  id, workspace_id, connected_by_user_id, platform,    -- instagram|threads|x
  external_account_id, handle, account_type,           -- business|creator
  access_token_enc, refresh_token_enc, token_expires_at,
  status, health_score, connected_at
)
app_config (id, scope, workspace_id, key, value_enc, updated_by, updated_at)

-- Content & publishing
posts (
  id, workspace_id, author_user_id, base_caption, base_media[],
  mode, status, created_at                              -- mode: broadcast|per_account|ai_spun
)
post_targets (
  id, post_id, account_id, caption, media[], hook,
  status, scheduled_at, jitter_offset, published_at,
  external_post_id, error                               -- per-account = 1 job
)
ai_generations (id, post_id, type, model, prompt, output, cost, created_at)

-- Analytics & safety
analytics (id, account_id, post_target_id, captured_at,
  reach, impressions, likes, comments, shares, followers)
rate_usage (id, account_id, window_start, posts_count, dm_count)
audit_log (id, workspace_id, actor_user_id, action, target, meta, created_at)
health_events (id, account_id, type, severity, detail, created_at)
```

---

## Part D — Phase-by-phase build plan

> 📦 **Each phase format:** 🎯 Goal · 🔗 Link to previous phase · 🏗️ Architecture/functions · 🖥️ UI · 🔌 Real-service connect · ⚡ Live/realtime · 🤖 AI-editor prompt · ✅ Acceptance test · 🧑‍💻 What you must do (3rd-party). Build phases in order — each phase deployed + tested before the next.

### Phase 0 — Foundation & skeleton

- **🎯 Goal:** Monorepo, DB, auth, deploy pipeline, admin shell.
- **🏗️ Functions/modules:** project scaffold (NX), Prisma schema (Part C4), Better-Auth login + 2FA, base RBAC, health-check endpoint, Docker + CI.
- **🖥️ UI:** Login, signup, empty Dashboard + Admin sidebar (Accounts, Compose, Calendar, Analytics, Team, Settings).
- **🔌 Connect:** Postgres (Supabase), Redis (Upstash).
- **🤖 AI-editor prompt:** *"Scaffold an NX monorepo with a Next.js web app and a NestJS api. Add Prisma with this schema [paste C4]. Implement Better-Auth email+password with TOTP 2FA and an RBAC guard (owner/manager/member). Add a Dockerfile and docker-compose for postgres+redis. Create an admin layout with sidebar routes: Accounts, Compose, Calendar, Analytics, Team, Settings."*
- **✅ Test:** Signup/login + 2FA works, DB migrates, app deploys, health endpoint green.
- **🧑‍💻 What you must do:** Create a Supabase project + Redis instance; generate `MASTER_ENCRYPTION_KEY` and put it in the deploy env (this is the only env secret); set up domain + HTTPS.

### Phase 1 — Admin-config (env via UI) + Settings

- **🎯 Goal:** All keys entered via UI. (Implements C1.)
- **🔗 Link:** Use Phase 0 auth/RBAC so only the owner can access Settings.
- **🏗️ Functions:** `getConfig`/`setConfig` (encrypt/decrypt), `app_config` CRUD, "Test connection" validators per provider, audit log.
- **🖥️ UI:** Setup Wizard (first-run) + Settings → Integrations tabs: Meta, X, AI (OpenRouter/self-host), Storage, Email, Payments. Each field: masked input + Save + Test. Status badges (set / not set).
- **🔌 Connect:** values stored encrypted in DB; runtime config service.
- **🤖 AI-editor prompt:** *"Build a Settings/Integrations module. Create an encrypted app_config store (AES-256-GCM using MASTER_ENCRYPTION_KEY). Add a setup wizard and a settings UI with masked inputs and a 'Test connection' action per provider (Meta, X, OpenRouter, S3, SMTP, Razorpay). Never expose stored secrets to the client; only show set/not-set and last 4 chars."*
- **✅ Test:** Save key → reload → still works (encrypted), "Test connection" passes/fails correctly, secrets never leak to client/logs.
- **🧑‍💻 What you must do:** Nothing yet (you'll add keys via the wizard in later phases).

### Phase 2 — Connect + Post (Instagram first, single account)

- **🎯 Goal:** Connect one IG account via OAuth + publish one manual post.
- **🔗 Link:** Meta keys come from the Phase 1 wizard; token stored in the Vault (C2).
- **🏗️ Functions:** `startOAuth(platform)`, `oauthCallback` (code→token, encrypt, store), `refreshToken`, IG publish flow: `createMediaContainer()` → `pollStatus()` (until FINISHED) → `publishMedia()`. Public media URL via storage.
- **🖥️ UI:** Accounts page → "Connect Instagram" button → OAuth → connected card (handle, type, status). Compose (basic): caption + image + "Post now".
- **🔌 Connect:** Instagram Graph API. Business/Creator account required. (The new Instagram Platform API / Direct Login supports Business/Creator even without an FB Page.)
- **⚡ Live:** publish status updates in UI over WebSocket; container poll in worker.
- **🤖 AI-editor prompt:** *"Implement Instagram OAuth connect storing encrypted long-lived tokens. Implement single-image publish: POST /{ig-user-id}/media (image_url, caption) → poll /{container-id}?fields=status_code until FINISHED → POST /{ig-user-id}/media_publish. Upload media to S3 to get a public URL first. Surface per-step status over WebSocket."*
- **✅ Test:** A photo publishes live via API to your own IG Business test account.
- **🧑‍💻 What you must do:** Create a Meta Developer app (Business type) → add Instagram use-case → set OAuth redirect URI → enter App ID/Secret in the wizard. Convert your IG to Business/Creator. (In dev mode only your test accounts work.)

### Phase 3 — AI Content Engine + approval queue

- **🎯 Goal:** From a script/topic, AI generates hooks + caption + image; human approves.
- **🔗 Link:** AI keys from Phase 1; output feeds into Compose.
- **🏗️ Functions (LangGraph multi-agent):** `ideaAgent` → `hookAgent` (3–5 variants) → `captionAgent` (platform-tone) → `imageAgent` (Flux/SDXL) → `qaAgent` (brand+safety). Cost log → `ai_generations`. Cost-aware routing (small model for small tasks).
- **🖥️ UI:** "✨ Generate" in Compose: input box (topic/script) → hook options (pick) → caption editable → image preview/regenerate → "Send to approval". Approval queue page.
- **🔌 Connect:** OpenRouter or self-host (Ollama + ComfyUI).
- **⚡ Live:** streaming generation (token stream) in UI; image job progress.
- **🤖 AI-editor prompt:** *"Build an AI content pipeline with LangGraph: idea→hook(5 variants)→caption(platform-specific)→image(Flux via ComfyUI/fal)→QA(brand+safety). Make the provider configurable from app_config (OpenRouter or local Ollama). Stream text to the UI and log model+cost to ai_generations. Add an approval queue before anything is schedulable."*
- **✅ Test:** Give a topic → get 5 hooks + caption + image; scheduling allowed only after approval.
- **🧑‍💻 What you must do:** Enter OpenRouter key in the wizard, or run Ollama + ComfyUI on a GPU server and enter its URL.

### Phase 4 — Scheduling, Calendar & Anti-Ban Engine

- **🎯 Goal:** Multi-account fan-out + safe scheduling. (Implements C3.)
- **🔗 Link:** approved content + connected accounts; each account = one `post_targets` row = one job.
- **🏗️ Functions:** `schedulePost(post, accounts, mode)`, BullMQ delayed jobs, anti-ban: `spinContent`, `jitter`, `rateGovernor`, `volumeRamp`, `contentRightsCheck`; retry + dead-letter queue; per-target status.
- **🖥️ UI:** Compose modes (Broadcast / Per-account / AI-spun) + account multi-select + per-account preview; Calendar (drag-drop reschedule); per-account status chips (✅/❌/retry).
- **🔌 Connect:** publishers reuse the Phase 2 IG flow per account.
- **⚡ Live:** calendar realtime updates; job status over WebSocket.
- **🤖 AI-editor prompt:** *"Implement scheduling via BullMQ delayed jobs, one job per account (post_targets). Add an anti-ban layer: per-account content variation, randomized timing jitter, a rate governor enforcing IG 100/day & Threads 250/day, a volume-ramp gate for new accounts, and a content-rights check. Add retries with a dead-letter queue and a drag-drop calendar with per-account status."*
- **✅ Test:** 1 base post → 5 accounts → 5 different variations published at different times; if one fails the rest are unaffected; limits are never crossed.
- **🧑‍💻 What you must do:** Nothing (logic is internal). Just keep 2–3 test accounts connected for testing.

### Phase 5 — Multi-platform: Threads + X

- **🎯 Goal:** Add Threads + X adapters.
- **🔗 Link:** same publisher interface, new platform modules.
- **🏗️ Functions:** `PlatformAdapter` interface (connect, publish, fetchInsights, limits). Threads: container → ~30s wait → `threads_publish` (250/day, public media URL). X: v2 post; link-post cost flag (URL = ~$0.20) → UI warning + per-workspace budget cap.
- **🖥️ UI:** account cards per platform; compose adapts per-platform (char limits: X 280, Threads 500; IG media required); X cost-estimate badge.
- **🔌 Connect:** Threads API + X API v2 (pay-per-use credits).
- **🤖 AI-editor prompt:** *"Add a PlatformAdapter interface and implement Threads (container→wait 30s→threads_publish, 250/day limit, public media URLs) and X v2 (text/media post). For X, detect link posts and show an estimated cost (~$0.20/link post) and enforce a per-workspace monthly budget cap from app_config."*
- **✅ Test:** A post goes live on both Threads and X; X link-post shows a cost warning; limits respected.
- **🧑‍💻 What you must do:** Add the Threads use-case in the Meta app (`threads_basic`, `threads_content_publish`). Create an X Developer account + load pay-per-use credits; enter X keys in the wizard.

### Phase 6 — Team & invite-based onboarding

- **🎯 Goal:** Send an invite link → users connect their own accounts (agency model).
- **🔗 Link:** `workspaces`/`memberships`/`invites` (C4); RBAC (C2).
- **🏗️ Functions:** `createInvite(role, email?)` (single-use, expiry), `acceptInvite(token)` → membership + OAuth connect, `revokeAccount`.
- **🖥️ UI:** Team page (members + roles), "Invite" → copy link; invite-accept landing → "Connect your account"; per-account owner/connected-by shown.
- **⚡ Live:** "account just connected" realtime toast in admin.
- **🤖 AI-editor prompt:** *"Add workspaces, memberships, and single-use expiring invites. Build an invite link flow: recipient opens link, authenticates, and runs platform OAuth so their account is added to the inviter's workspace with a clear consent screen. Add role-based access and an account revoke/disconnect option."*
- **✅ Test:** From another device, an invite link → a friend's account connects and shows in the panel; revoke works.
- **🧑‍💻 What you must do:** Most important — **Meta App Review / Advanced Access** is required to manage other people's accounts. Submit it (see E1 playbook). Complete Business Verification first.

### Phase 7 — Analytics dashboard

- **🎯 Goal:** Per-account + aggregate insights.
- **🔗 Link:** map insights via publishers' `external_post_id`.
- **🏗️ Functions:** scheduled `collectInsights` worker (every 6–12 hours) → `analytics` table; aggregations; best-time + best-hook computation.
- **🖥️ UI:** charts (Recharts/Tremor): reach, impressions, engagement, follower growth; per-account + workspace; "best performing" cards.
- **⚡ Live:** dashboard auto-refresh; manual "sync now".
- **🤖 AI-editor prompt:** *"Add an insights collector worker that polls each platform's insights API every 6–12h into an analytics table, respecting rate limits. Build a dashboard with per-account and aggregate charts (reach, impressions, engagement, follower growth) and 'best time to post' + 'best hook' computations."*
- **✅ Test:** A published post's metrics appear in the dashboard within 12h; aggregates are correct.
- **🧑‍💻 What you must do:** Include insights permissions in the app review.

### Phase 8 — Billing, hardening & scale

- **🎯 Goal:** Production-ready SaaS.
- **🏗️ Functions:** subscription plans (per-account/per-workspace pricing), Razorpay/Cashfree webhooks, usage metering (X cost pass-through), rate-limit hardening, observability (logs/metrics/alerts), backups, autoscaling workers.
- **🖥️ UI:** Billing page, plan limits, usage meter, X-cost spend view.
- **🤖 AI-editor prompt:** *"Add subscription billing with Razorpay (plans + webhooks), meter X API spend per workspace and pass it through, add structured logging/metrics/alerts, automated DB backups, and horizontally scalable workers. Add per-plan limits enforced in the rate governor."*
- **✅ Test:** Paid signup → plan limits enforced; X spend tracked; load test passes; backup restore verified.
- **🧑‍💻 What you must do:** Razorpay/Cashfree account + KYC; production deploy infra; confirm final Meta/X production access.

---

## Part E — Reference appendices

### E1. Meta App Review / Advanced Access playbook

> 📋 **Reality:** Approval is hard + slow (people have taken 3 months + multiple attempts). Plan ahead.

- Do **Business Verification first** (2–7 days; otherwise review is blocked).
- Submit the permissions you need (`instagram_content_publish`, `instagram_business_basic`, `threads_basic`, `threads_content_publish`, `insights`) in **one submission**.
- Give each permission a clear justification + screencast (show OAuth grant + actual usage).
- **Advanced Access** is mandatory to manage others' (clients'/friends') accounts; standard access is only your own/test accounts.
- New project → build on **Instagram Business API** (Basic Display is deprecated).
- Set **test users** in the production app so the reviewer can test.

### E2. Platform cheat-sheet (2026)

| Platform | Account | Publish limit | Key specs | Cost |
| --- | --- | --- | --- | --- |
| Instagram | Business/Creator | ~100 posts / 24h | Reels 9:16, 5–90s, H.264/HEVC; container→poll→publish; alt_text supported | Free (API) |
| Threads | Threads profile | 250 posts + 1000 replies / 24h | ~30s wait after container; public media URL required | Free |
| X (Twitter) | X account | Pay-per-use (no free tier for new) | 280 chars; OAuth 2.0 | ~$0.015/post; ~$0.20 link-post; reads ~$0.005 |

### E3. Open-source building blocks

| Layer | Repo / Lib | License (verify) |
| --- | --- | --- |
| Base scheduler | Postiz (gitroom/postiz-app) | Apache-2.0 / AGPL-3.0 (check fork!) |
| IG/FB SDK | facebook-nodejs-business-sdk | Permissive |
| X SDK | twitter-api-v2 | Apache-2.0 |
| Auth/OAuth | Better-Auth / Lucia / Passport | MIT |
| LLM host | Ollama / vLLM | MIT / Apache |
| Orchestration | LangGraph / CrewAI | MIT |
| Image gen | ComfyUI / SDXL / Flux | GPL / check weights |
| Queue | BullMQ | MIT |
| Media | sharp + ffmpeg | Apache / LGPL |
| Charts | Recharts / Tremor / ECharts | MIT |
| DB/Auth/Storage | Supabase | Apache-2.0 |
| Glue (optional) | n8n / Flowise | n8n = fair-code (SaaS limits!); Flowise = Apache |

### E4. Glossary (non-technical)

| Term | Meaning |
| --- | --- |
| OAuth | A safe way to connect an account — granting permission without sharing the password |
| Token | The digital "key" received after connecting, which the app uses to act on the account |
| Container (IG/Threads) | A "draft" built before publishing that you poll and then publish |
| Rate limit | How many API calls are allowed per day/hour |
| CIB | Coordinated Inauthentic Behavior — Meta's ban-trigger (same content, many accounts) |
| Jitter | A random time gap so posts don't go out "bot-like" all at once |
| RLS | A DB-level rule so one tenant can't see another's data |
| App Review | Meta's approval that lets you use others' accounts in production |

---

> ✅ **Build order (recap):** Phase 0 → 1 → 2 → 3 → 4 → 5 → 6 → 7 → 8. For each phase: build → deploy → acceptance test → complete "what you must do" → only then the next. This lets a single AI editor build end-to-end without re-prompting.
