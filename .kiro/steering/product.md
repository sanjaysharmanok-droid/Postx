# Product

**Multi-Account AI Social Panel** — a SaaS web panel to manage multiple Instagram / Threads / X accounts from one place.

## What it does
- Connect social accounts via OAuth (invite-link onboarding, no repeat login)
- Generate content with AI: hooks, captions, images (human approval before publish)
- Schedule + publish with per-account safe variation
- Show analytics/insights in one dashboard
- All via **official platform APIs** — no scraping, no bot-login, no fake engagement

## Four non-negotiable principles
1. **Ban-proof** — Anti-Ban Engine (content spin, timing jitter, rate governor, volume ramp, content-rights, health monitor)
2. **Secure** — AES-256-GCM at rest, HTTPS, Postgres RLS multi-tenant isolation, RBAC, 2FA, audit logs
3. **Fully working** — every phase has an acceptance test
4. **Scalable** — BullMQ queue + per-account isolation

## Config principle
Operator keeps only `MASTER_ENCRYPTION_KEY` in env. All other keys (Meta, X, AI, SMTP, payments) are entered via admin UI and stored encrypted. Never expose secrets to client/logs — show only set/not-set/last-4.

## Business reality (2026)
- X API is pay-per-use: ~$0.015/post, ~$0.20/link-post, ~$0.005/read. Warn + cap budgets.
- IG + Threads free (rate limits only).
- Meta App Review is slow (~3 months); Advanced Access needed to manage others' accounts.

See `docs/MASTER_BUILD_SPEC.md` and `docs/PROJECT_CONTEXT.md` for full detail.
