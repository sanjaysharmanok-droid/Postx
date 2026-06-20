# 📦 Postiz Inventory — what we inherit, what we add

Snapshot of `gitroomhq/postiz-app` at version **v1.47.0** (cloned to `base/postiz/`). This maps our spec's data model and modules to what Postiz already provides, so we know exactly what to build vs. extend.

## Stack reality (vs. our spec)

| Layer | Spec said | Postiz uses | Decision |
| --- | --- | --- | --- |
| Monorepo | NX / Turborepo | **pnpm-workspace** | Use pnpm-workspace (already configured). Update spec. |
| Web | Next.js + Tailwind + shadcn | Next.js + Tailwind | ✅ matches |
| API | NestJS | NestJS | ✅ matches |
| DB/ORM | Postgres + Prisma | Postgres + Prisma 6.5 | ✅ matches |
| Queue | BullMQ + Redis | BullMQ + Redis | ✅ matches |
| AI orchestration | LangGraph / CrewAI | **Mastra** (via `@ag-ui/mastra`, `mastra_*` tables) | Reconsider. Mastra is solid; we can keep it or layer LangGraph. **Keep Mastra** for the existing flows, use LangGraph for our new content pipeline. |
| Auth | Better-Auth / Lucia / NextAuth | Custom Postiz auth | Keep Postiz auth, add 2FA on top. |
| Node | — | **Node 22.12+, pnpm 10.6+** | Confirm dev env matches. |

## Top-level layout (Postiz)

```
base/postiz/
├── apps/
│   ├── backend/         # NestJS API (auth, posts, integrations)
│   ├── frontend/        # Next.js dashboard
│   ├── orchestrator/    # workers (queue consumers, schedulers)
│   ├── commands/        # CLI / cron commands
│   ├── extension/       # browser extension (we likely don't need this)
│   └── sdk/             # public SDK package
├── libraries/
│   ├── helpers/                 # shared utils
│   ├── nestjs-libraries/        # ⭐ the bulk: db, integrations, queue, services
│   └── react-shared-libraries/  # shared React components
├── docker-compose.dev.yaml
└── pnpm-workspace.yaml
```

The bulk of code that matters for us is in `libraries/nestjs-libraries/src/`:
- `database/prisma/schema.prisma` — 45+ models (970 lines)
- `integrations/social/` — 30+ platform providers (incl. Instagram, Threads, X)
- `database/prisma/posts/`, `organizations/`, `subscriptions/`, `webhooks/`, `oauth/`, `media/`, etc.

## Data model map (our spec → Postiz)

| Our spec | Postiz model | Status |
| --- | --- | --- |
| `workspaces` | `Organization` | ✅ exists — rename in our docs to `Organization` for consistency |
| `users` | `User` | ✅ exists |
| `memberships` | `UserOrganization` (with `Role` enum) | ✅ exists |
| `invites` | (no direct model — invite logic is in agency flow) | ⚠️ verify, may need extension |
| `social_accounts` | `Integration` | ✅ exists, has `providerIdentifier`, `token`, `tokenExpiration`, etc. |
| `posts` | `Post` | ✅ exists |
| `post_targets` | (not a separate model — Postiz uses one `Post` per `Integration`) | ⚠️ Postiz already does fan-out (a "post group" with one row per integration). Verify pattern matches our anti-ban one-job-per-account model. |
| `ai_generations` | `mastra_ai_spans`, `mastra_evals`, `mastra_traces` (Mastra audit tables) | ✅ for Mastra flows; we'll add our own `AiGeneration` for non-Mastra LangGraph runs |
| `app_config` | ❌ **MISSING** | 🆕 add (our Admin-Config module — Phase 1) |
| `rate_usage` | ❌ **MISSING** | 🆕 add (our Anti-Ban module — Phase 4) |
| `audit_log` | ❌ **MISSING** | 🆕 add (Phase 1) |
| `health_events` | ❌ **MISSING** | 🆕 add (Phase 4) |
| `analytics` | ❌ **MISSING** as a unified table (some per-provider stats exist) | 🆕 add (Phase 7) |

## Existing platform providers we inherit

Already implemented in `integrations/social/`:
- ✅ `instagram.provider.ts` (1084 lines)
- ✅ `instagram.standalone.provider.ts` (no FB Page, just IG Direct Login)
- ✅ `threads.provider.ts` (644 lines)
- ✅ `x.provider.ts` (853 lines)
- Plus 26 others (LinkedIn, TikTok, YouTube, Pinterest, Reddit, Bluesky, Mastodon, Discord, Telegram, Slack, Farcaster, Nostr, Threads, GMB, Dribbble, Medium, Dev.to, Hashnode, Wordpress, etc.)

> We should treat these as ground truth for OAuth + publish flows. Our Phase 2/5 "build IG OAuth + publish" is therefore mostly about **wiring the existing providers into our admin-config + anti-ban pipeline**, not writing new OAuth code.

## What we add (the 4 custom modules)

### 1. Admin-Config (`libraries/nestjs-libraries/src/config/`)
- New Prisma model: `AppConfig { id, scope, organizationId?, key, valueEnc, updatedBy, updatedAt }`
- `ConfigService.getConfig(key, scope?)` / `setConfig(key, value)` with libsodium / AES-256-GCM
- `MASTER_ENCRYPTION_KEY` is the only env secret. All Postiz env vars become DB-driven.
- "Test connection" validators per provider.
- New frontend route: `/settings/integrations` with masked inputs + status badges.

### 2. Anti-Ban Engine (`libraries/nestjs-libraries/src/anti-ban/`)
- New Prisma models: `RateUsage`, `HealthEvent`, plus `JitterOffset` field on the post-target equivalent.
- 6 modules from spec C3: Spinner, Jitter, RateGovernor, VolumeRamp, ContentRights, HealthMonitor.
- Hook into the existing publish queue (`apps/orchestrator/`) before the actual provider call.

### 3. Multi-tenant / Invite hardening
- Verify Postiz invite flow is single-use + expiring (audit `Organization`/`UserOrganization` flows).
- Add Postgres RLS policies via Supabase migrations.
- Strengthen RBAC checks at API guards.

### 4. AI Engine (`libraries/nestjs-libraries/src/ai-engine/`)
- LangGraphJS pipeline: `idea → hook (5 variants) → caption → image → QA`.
- Provider-agnostic: read `app_config` to pick OpenRouter / Ollama / etc.
- Cost logging into `AiGeneration` table.
- Approval queue UI in frontend.

## Compliance checklist (AGPL)

- [x] `LICENSE` (AGPL-3.0) at our repo root.
- [x] `NOTICE.md` with upstream attribution.
- [ ] Preserve Postiz copyright headers in any file we copy/modify.
- [ ] Add a "Source code" link in the deployed UI footer (AGPL §13).
- [ ] Use `SPDX-License-Identifier: AGPL-3.0-or-later` header on new source files.

## Next concrete actions (Phase 0)

1. Confirm Node 22 + pnpm 10 installed.
2. Set up local infra: `docker compose -f base/postiz/docker-compose.dev.yaml up -d` (postgres + redis).
3. Copy `base/postiz/.env.example` → `.env`, fill in DB + Redis URLs + `JWT_SECRET` + our new `MASTER_ENCRYPTION_KEY`.
4. `cd base/postiz && pnpm install` (this also runs `prisma generate`).
5. `pnpm prisma-db-push` to materialize the schema.
6. `pnpm dev` to boot frontend + backend + orchestrator.
7. Verify login + base UI works.
8. **Then** start adding our 4 custom modules per the plan above.
