# Multi-Account AI Social Panel

[![License: AGPL v3](https://img.shields.io/badge/License-AGPL_v3-blue.svg)](./LICENSE)

A SaaS web panel to manage **multiple Instagram / Threads / X accounts** from one place. Connect accounts via OAuth, generate content with AI (hooks, captions, images), and schedule + publish safely with per-account variation — all through **official platform APIs** (no scraping, no bot-login).

> **License:** AGPL-3.0. This project is built on top of [Postiz](https://github.com/gitroomhq/postiz-app) (also AGPL-3.0). See [`NOTICE.md`](./NOTICE.md) and [`docs/LICENSING_DECISION.md`](./docs/LICENSING_DECISION.md).

## Why this exists

Agencies and creators juggling many social accounts face two problems: content production at scale, and **getting banned** when posting identical content across accounts. This panel solves both — an AI content engine plus an **Anti-Ban Engine** that varies content, jitters timing, and respects rate limits per account.

## Core principles

- 🛡️ **Ban-proof** — anti-ban logic built in (content spinning, jitter, rate limits, health monitoring)
- 🔒 **Secure** — AES-256-GCM encryption, multi-tenant RLS isolation, RBAC, 2FA
- ✅ **Fully working** — every build phase ships with an acceptance test
- 📈 **Scalable** — BullMQ queue + per-account job isolation

> The operator keeps **one** secret in the environment (`MASTER_ENCRYPTION_KEY`). Every other key is entered through the admin UI and stored encrypted.

## Tech stack (reference)

Next.js + Tailwind + shadcn/ui · NestJS · PostgreSQL + Prisma (Supabase) · BullMQ + Redis · LangGraph + OpenRouter/Ollama · Flux/SDXL via ComfyUI · Docker.

Base repo strategy: fork **Postiz** and merge 4 custom modules (AI Engine, Multi-tenant/Invite, Anti-Ban, Admin-Config). **Verify the LICENSE of the commit you fork.**

## Documentation

| Doc | Purpose |
| --- | --- |
| [`docs/MASTER_BUILD_SPEC.md`](./docs/MASTER_BUILD_SPEC.md) | Full build spec — Parts A (business/legal) → E (appendices), phase-by-phase plan |
| [`docs/PROJECT_CONTEXT.md`](./docs/PROJECT_CONTEXT.md) | Condensed starter context — read this first to orient |
| [`docs/RESEARCH_OPEN_SOURCE.md`](./docs/RESEARCH_OPEN_SOURCE.md) | Dependency-license matrix + version notes |
| [`docs/LICENSING_DECISION.md`](./docs/LICENSING_DECISION.md) | Why we picked AGPL-3.0 + compliance checklist |

## Build roadmap

`Phase 0` Foundation → `1` Admin-config → `2` IG connect+post → `3` AI engine → `4` Scheduling+Anti-Ban → `5` Threads+X → `6` Team/invites → `7` Analytics → `8` Billing/scale

Build each phase fully (build → deploy → acceptance test) before starting the next.

## Operator quick-start checklist

- [ ] Meta Developer account + **Business Verification** (start early — slow)
- [ ] Meta App (Instagram + Threads) → App Review / Advanced Access
- [ ] X Developer account + pay-per-use credits (X is expensive in 2026)
- [ ] AI provider key (OpenRouter) or self-hosted GPU (Ollama + ComfyUI)
- [ ] Postgres + Redis + object storage (Supabase + Upstash + S3)
- [ ] Domain + HTTPS (required for OAuth + public media URLs)
- [ ] Payment gateway (Razorpay/Cashfree) if selling as SaaS
