# Project Structure

## Target monorepo layout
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
│   ├── MASTER_BUILD_SPEC.md # full spec (Parts A–E + phases)
│   └── PROJECT_CONTEXT.md   # condensed starter context
├── docker-compose.yml       # postgres + redis for local dev
├── .env.example             # only MASTER_ENCRYPTION_KEY + DB/Redis URLs
└── README.md
```

## Data model (key tables)
- **Tenancy:** `workspaces`, `users`, `memberships` (owner|manager|member), `invites`
- **Accounts/secrets:** `social_accounts` (encrypted tokens), `app_config` (encrypted keys)
- **Content:** `posts` (base, mode: broadcast|per_account|ai_spun), `post_targets` (per-account = 1 job), `ai_generations`
- **Analytics/safety:** `analytics`, `rate_usage`, `audit_log`, `health_events`

**Key relationship:** one `post` fans out into many `post_targets` (one per selected account). Each `post_target` = one BullMQ job with its own spun content, jitter offset, and status.

## Conventions
- Every tenant-scoped row carries `workspace_id`; enforce via Postgres RLS.
- One job per account (`post_targets`) — never blast identical content.
- New platforms implement the `PlatformAdapter` interface (connect, publish, fetchInsights, limits).
- Anti-ban pipeline order: spin → rights-check → rate-governor → jitter → volume-ramp → publish → health-monitor.

## Build order (phases — build each fully before the next)
0 Foundation · 1 Admin-config · 2 IG connect+post · 3 AI engine · 4 Scheduling+Anti-Ban · 5 Threads+X · 6 Team/invites · 7 Analytics · 8 Billing/scale
