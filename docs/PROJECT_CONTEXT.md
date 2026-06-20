# 📌 Project Starter Context — Multi-Account AI Social Panel

This is the **working context** for the project: a condensed, build-ready briefing that pairs with the full [`MASTER_BUILD_SPEC.md`](./MASTER_BUILD_SPEC.md). Read this first to orient, then dive into the spec for phase details.

---

## 1. What we're building (in plain terms)

A **SaaS web panel** for agencies and creators to run **many social accounts** (Instagram, Threads, X) from one place. Users connect accounts via OAuth through invite links, AI generates the content (hooks, captions, images), and the system schedules + publishes it safely with per-account variation so the accounts don't get flagged or banned. All insights land in one analytics dashboard.

**Everything uses official platform APIs.** No scraping, no bot logins, no fake engagement.

### The core value proposition
- **One panel, many accounts** — agency-friendly multi-tenant model.
- **AI does the heavy lifting** — content generation pipeline with human approval.
- **Ban-proof by design** — the Anti-Ban Engine is the product's moat.
- **Zero `.env` editing** — operators configure everything from the admin UI.

---

## 2. The four pillars (non-negotiable design principles)

| Pillar | What it means in practice |
| --- | --- |
| 🛡️ **Ban-proof** | Anti-Ban Engine: content spinning, timing jitter, rate governor, volume ramp, content-rights check, health monitor. |
| 🔒 **Secure** | AES-256-GCM encryption at rest, HTTPS in transit, Postgres RLS multi-tenant isolation, RBAC, 2FA, audit logs. |
| ✅ **Fully working** | Every phase ships with a concrete acceptance test. No half-features. |
| 📈 **Scalable** | BullMQ queue + per-account job isolation + horizontally scalable workers. |

---

## 3. System at a glance

```
┌─────────────┐   REST/WS   ┌──────────────────────────────┐
│  Next.js UI │────────────▶│  NestJS API + Config Service │
│ (admin+dash)│             └──────────────┬───────────────┘
└─────────────┘                            │
                          ┌────────────────┼────────────────┐
                          ▼                ▼                ▼
                   ┌────────────┐  ┌──────────────┐  ┌─────────────┐
                   │ PostgreSQL │  │ BullMQ/Redis │  │ Token Vault │
                   │  + Prisma  │  │   (queue)    │  │ (encrypted) │
                   └────────────┘  └──────┬───────┘  └─────────────┘
                                          ▼
                                   ┌──────────────┐
                                   │   Workers    │
                                   └──────┬───────┘
                          ┌───────────────┼───────────────┐
                          ▼               ▼               ▼
                  ┌──────────────┐ ┌──────────────┐ ┌──────────────┐
                  │ AI Orchestr. │ │ Anti-Ban Eng.│ │  Platforms   │
                  │  (LangGraph) │ │ (variation,  │ │ IG/Threads/X │
                  │  LLM + Image │ │ jitter,limit)│ │   adapters   │
                  └──────────────┘ └──────────────┘ └──────────────┘
```

---

## 4. Reference tech stack

- **Monorepo:** NX / Turborepo
- **Web:** Next.js (React) + Tailwind + shadcn/ui
- **API:** NestJS (Node) — Postiz-compatible
- **DB/ORM:** PostgreSQL + Prisma (Supabase, with RLS)
- **Queue:** BullMQ + Redis (Upstash)
- **AI text:** OpenRouter / Ollama / vLLM (cost-aware routing)
- **AI image:** Flux / SDXL via ComfyUI / fal.ai
- **AI orchestration:** LangGraph / CrewAI
- **Storage:** S3 / Supabase Storage + CDN (public media URLs)
- **Auth:** Better-Auth / Lucia / NextAuth (+ TOTP 2FA)
- **Secrets:** Admin-config in DB + `MASTER_ENCRYPTION_KEY` (the only env secret)
- **Payments:** Razorpay / Cashfree
- **Deploy:** Docker + Railway/Render/GCP

> **Base repo strategy:** Fork **Postiz** (`gitroom/postiz-app`) and merge 4 custom modules: AI Engine, Multi-tenant/Invite, Anti-Ban layer, Admin-Config. **Verify the LICENSE of the exact commit you fork** (Apache-2.0 vs AGPL-3.0 has SaaS implications).

---

## 5. Proposed monorepo structure (target)

```
multi-account-ai-social-panel/
├── apps/
│   ├── web/                 # Next.js admin panel + dashboard
│   └── api/                 # NestJS API
├── workers/                 # BullMQ workers (publish, insights, AI jobs)
├── packages/
│   ├── db/                  # Prisma schema + migrations + client
│   ├── config/              # Encrypted app_config service (getConfig/setConfig)
│   ├── anti-ban/            # Spinner, jitter, rate governor, volume ramp, health
│   ├── ai-engine/           # LangGraph agents (idea→hook→caption→image→QA)
│   ├── platforms/           # PlatformAdapter + instagram/threads/x adapters
│   └── shared/              # types, utils, crypto (AES-256-GCM)
├── docs/
│   ├── MASTER_BUILD_SPEC.md
│   └── PROJECT_CONTEXT.md
├── docker-compose.yml       # postgres + redis for local dev
├── .env.example             # only MASTER_ENCRYPTION_KEY + DB/Redis URLs
└── README.md
```

---

## 6. Data model summary (see C4 for full schema)

- **Tenancy:** `workspaces`, `users`, `memberships` (owner/manager/member), `invites`
- **Accounts/secrets:** `social_accounts` (encrypted tokens), `app_config` (encrypted keys)
- **Content:** `posts` (base), `post_targets` (per-account = 1 job), `ai_generations`
- **Analytics/safety:** `analytics`, `rate_usage`, `audit_log`, `health_events`

**Key relationship:** one `post` fans out into many `post_targets` (one per selected account). Each `post_target` is a single BullMQ job with its own spun content, jitter offset, and status.

---

## 7. The Anti-Ban Engine (the moat) — 6 modules

| # | Module | Breaks signal |
| --- | --- | --- |
| 1 | Content Spinner — unique caption/hook + image variant per account | Language similarity |
| 2 | Timing Jitter — randomized per-account gaps + best-time | Temporal clustering |
| 3 | Rate Governor — enforce IG 100/day, Threads 250/day, DM ~200/hr | Throttle/flag |
| 4 | Volume Ramp — slow start on new accounts, gradual increase | Sudden-spike |
| 5 | Content-Rights Check — source link + own commentary for news/photos | Copyright/DMCA |
| 6 | Account Health Monitor — track errors/shadowban/engagement, auto-pause | Cascading bans |

**Pipeline order:** spin → rights-check → rate-governor → jitter → volume-ramp → publish job → health-monitor.

---

## 8. Build phases (the roadmap)

| Phase | Deliverable | Operator action needed |
| --- | --- | --- |
| **0** | Monorepo, DB, auth+2FA, RBAC, admin shell, Docker/CI | Supabase + Redis + `MASTER_ENCRYPTION_KEY` + domain/HTTPS |
| **1** | Admin-config (encrypted keys via UI) + Settings wizard | None |
| **2** | Connect 1 IG account (OAuth) + publish 1 post | Meta app + IG Business account + OAuth redirect |
| **3** | AI content engine (LangGraph) + approval queue | OpenRouter key OR self-host Ollama+ComfyUI |
| **4** | Multi-account scheduling + Calendar + Anti-Ban Engine | 2–3 test accounts connected |
| **5** | Threads + X adapters (+ X cost guards) | Meta Threads use-case + X dev account + credits |
| **6** | Team + invite-based onboarding | **Meta App Review / Advanced Access** (start early!) |
| **7** | Analytics dashboard (insights collector) | Insights permissions in app review |
| **8** | Billing, hardening, scale (production SaaS) | Razorpay/Cashfree KYC + prod infra |

> **Golden rule:** build → deploy → pass acceptance test → complete operator action → only then move to the next phase.

---

## 9. Critical reminders & gotchas

- **X is expensive in 2026.** Pay-per-use: ~$0.015/post, **~$0.20/link-post**, ~$0.005/read. Warn users and cap budgets. IG + Threads are free (rate limits only).
- **Meta App Review is slow** (can take ~3 months + retries). Do Business Verification first and submit all permissions in one go. **Start this during Phase 0–2, not Phase 6.**
- **Advanced Access is mandatory** to manage other people's accounts. Standard access = your own/test accounts only.
- **Never expose secrets to the client.** UI shows only set/not-set/last-4.
- **Instagram needs Business/Creator accounts** and public media URLs (upload to S3 first).
- **Threads needs ~30s wait** after container creation before publishing.
- **Verify Postiz license** before building a commercial SaaS on top of it.

---

## 10. Where to go next

1. Read the full [`MASTER_BUILD_SPEC.md`](./MASTER_BUILD_SPEC.md) — Parts A–E.
2. Start **Phase 0** scaffold using the AI-editor prompt in Part D.
3. In parallel, kick off **Meta Business Verification** (it's the long pole).
4. Keep the Anti-Ban Engine (C3) front-of-mind — it's what makes this product viable.
