# 🔬 Open-Source Building Blocks — Research Notes

Research collected for every dependency in `MASTER_BUILD_SPEC.md` Part E3, before Phase 0 starts. Each entry: **license, version, install, notes for our use case.**

---

## 🚨 CRITICAL FINDING — Postiz license is AGPL-3.0

The base repo we planned to fork (`gitroomhq/postiz-app`) is licensed **GNU AGPL-3.0** (verified from the raw `LICENSE` file on the `main` branch — `https://raw.githubusercontent.com/gitroomhq/postiz-app/main/LICENSE`).

### What AGPL-3.0 means for a SaaS

AGPL is **copyleft + network-distribution clause**. If we run a *modified* version of an AGPL work on a network server (i.e. SaaS), every user of that server has the right to receive the **complete corresponding source code** of our modified version. Privacy-of-fork (the typical "internal only" GPL loophole) does **not** apply.

In practice for our project:
- Our anti-ban engine, AI engine, multi-tenant additions, admin-config — all of it would have to be released under AGPL-3.0 if we fork Postiz and run it as SaaS.
- Removing the LICENSE or stripping copyright headers is not an option (and would be infringement).
- "Linking from a separate process" (microservice boundary) is debated in courts and not safe to rely on.

### Options (a business decision, not a technical one)

1. **Accept AGPL** — open-source the whole panel under AGPL-3.0. You keep the moat through hosted convenience + brand + support, like Plausible / Mastodon / Nextcloud.
2. **Buy a commercial license from Postiz** — they offer one (commercial-friendly relicensing); contact them directly. This is the cleanest path if you want closed-source SaaS.
3. **Don't fork — build greenfield** — drop Postiz; scaffold the monorepo ourselves. We lose Postiz's pre-built scheduling + adapters + invite UI but keep full IP freedom. Adds ~3–6 weeks of work.
4. **Use Postiz only as reference (read, don't copy code)** — implement our own features inspired by their patterns. AGPL only triggers when you distribute *their* code; clean-room reimplementation is fine but legally tricky to prove later.

> **Recommendation:** decide before Phase 0 commits. If unsure, go with **option 3 (greenfield)** — the spec is detailed enough that we don't need Postiz to start, and we keep all options open.

---

## Per-library notes

### Base / scheduler

| Item | Detail |
| --- | --- |
| **Postiz** (`gitroomhq/postiz-app`) | License: **AGPL-3.0** (confirmed). 23k+ stars. Stack: NX + Next.js + NestJS + Prisma + Redis + BullMQ. Same architecture as our spec. Has scheduling, multi-account, AI editor, team-invite already. ⚠️ See decision above. |

### Platform SDKs

| Item | Detail |
| --- | --- |
| **`twitter-api-v2`** (`PLhery/node-twitter-api-v2`) | License: **Apache-2.0**. Latest: **1.23.2** (Nov 2025). Install: `npm i twitter-api-v2`. Strongly typed, supports v1.1 + v2, OAuth 2.0, 185+ dependents. The de-facto Node X client. |
| **`facebook-nodejs-business-sdk`** (`facebook/facebook-nodejs-business-sdk`) | Official Meta SDK. Covers Marketing API + Pages + Instagram + Business Manager. Use for Instagram Graph API operations (`/{ig-user-id}/media`, `/{container-id}`, `/{ig-user-id}/media_publish`). |
| **Threads API** | No official Node SDK — call Meta Graph endpoints directly. Flow: `POST /{threads-user-id}/threads` (create container) → wait ~30s → `POST /{threads-user-id}/threads_publish`. Limit: **250 posts/24h** + 1000 replies. Carousels count as one. Public media URL required. Tokens are app-scoped OAuth 2.0. Reference: `developers.facebook.com/docs/threads`. |
| **Avoid** | `dLiubchenko/threads-api` and similar reverse-engineered clients — these violate ToS and will get accounts banned. |

### Auth

| Item | Detail |
| --- | --- |
| **Better Auth** | License: MIT. Latest: **1.3.9**. Install: `npm i better-auth`. TypeScript-first, plugin-based. Built-in TOTP 2FA plugin (matches our Phase 0 requirement directly), OAuth providers, sessions, organizations/multi-tenancy plugin. Works with Next.js + NestJS via the community wrapper `nestjs-better-auth` (`ThallesP/nestjs-better-auth`). |

### Queue + scheduling

| Item | Detail |
| --- | --- |
| **BullMQ** | License: MIT. Use `@nestjs/bullmq` for NestJS integration. Supports **delayed jobs** (perfect for our jitter offsets), **retries with custom backoff**, **dead-letter queue**, **throttling/rate-limiting**, **repeatable cron**. Workers v4+ include the scheduler internally. Reference: `docs.bullmq.io`. |

### AI orchestration + models

| Item | Detail |
| --- | --- |
| **LangGraphJS** (`langchain-ai/langgraphjs`) | License: MIT. Multi-agent + custom workflow framework. For our `idea→hook→caption→image→QA` pipeline, use plain LangGraph or `@langchain/langgraph-supervisor` (hierarchical supervisor agent) or `@langchain/langgraph-swarm` (peer hand-off). Supervisor pattern fits us best (the QA agent reviews/loops). |
| **OpenRouter** | Hosted multi-LLM gateway. Single API key, route to GPT-4o / Claude / Llama / etc. with cost-aware routing. Charge passes through. Stored in `app_config` per workspace. |
| **Ollama** | License: MIT. Self-host LLMs. HTTP API on `http://<host>:11434`. Use this for cost-zero local inference on our GPU. `npm i ollama` (official client) or call REST directly. |
| **vLLM** | License: Apache-2.0. Higher-throughput LLM server (alternative to Ollama for production GPU). |

### AI image

| Item | Detail |
| --- | --- |
| **ComfyUI** | License: GPL — but only the orchestrator. Model weights (Flux, SDXL) have their own licenses; **verify each weight's license for commercial use**. Flux Schnell: Apache-2.0; Flux Dev: non-commercial. SDXL: CreativeML Open RAIL++. |
| **fal.ai** | Hosted Flux/SDXL — pay-per-image, no infra. Good fallback if no GPU. |

### Storage / media

| Item | Detail |
| --- | --- |
| **Supabase Storage** or **S3** | Public bucket for media URLs (IG/Threads need public URLs). |
| **`sharp`** | License: Apache-2.0. Fast image resize/crop — use for per-account image variants in the Anti-Ban Spinner module. |
| **`fluent-ffmpeg`** + ffmpeg | LGPL (ffmpeg). Video transcode for Reels (9:16, H.264/HEVC, 5–90s). |

### Database / multi-tenancy

| Item | Detail |
| --- | --- |
| **PostgreSQL + Prisma** | Standard. |
| **Supabase RLS + Prisma** | Use **Supabase migrations** for RLS policies (don't manage RLS via Prisma; recent community guidance is that mixing Prisma migrations with RLS policies causes drift). Prisma stays for schema + queries; Supabase SQL migrations layer RLS on top. The `prisma-extension-supabase-rls` extension forwards the JWT to set Postgres GUCs. Reference: `metadesignsolutions.com/blog/supabase-rls-patterns-production-guide-multi-tenant-saas`. |

### Payments

| Item | Detail |
| --- | --- |
| **Razorpay** | Official `razorpay` npm package. Subscriptions + webhooks supported. Critical: server-side order creation, **always verify signature** with `key_secret`, listen to webhooks for redundancy. India-friendly (UPI, cards, netbanking). |
| **Cashfree** | Alternative; similar API surface. |

### Charts (analytics dashboard)

| Item | Detail |
| --- | --- |
| **Recharts / Tremor** | MIT. Tremor pairs nicely with Tailwind + shadcn/ui (already our stack). |

### Glue (optional — for power users)

| Item | Detail |
| --- | --- |
| **n8n** | **fair-code** (Sustainable Use License, not OSI-approved). SaaS resale restrictions — don't bundle. We can support n8n via webhooks from outside our app. |
| **Flowise** | License: Apache-2.0. Safer alternative if we want bundled flow-builder. |

---

## License-risk summary (for SaaS)

| Library | Risk for closed-source SaaS |
| --- | --- |
| Postiz (AGPL-3.0) | 🔴 **High** — copyleft over network |
| n8n (fair-code) | 🟠 **Medium** — restricts hosted resale |
| ComfyUI weights (Flux Dev, SDXL non-commercial variants) | 🟠 **Medium** — verify each weight |
| Ollama / vLLM / LangGraph / BullMQ / Better Auth / Tremor / sharp | 🟢 **Low** — MIT/Apache |
| `twitter-api-v2` | 🟢 Apache-2.0 |
| Meta SDK | 🟢 Permissive |

---

## Recommended starter dependency manifest (for greenfield Phase 0)

```jsonc
// apps/api (NestJS)
{
  "@nestjs/core": "^10",
  "@nestjs/common": "^10",
  "@nestjs/bullmq": "^10",
  "bullmq": "^5",
  "prisma": "^5",
  "@prisma/client": "^5",
  "better-auth": "^1.3",
  "libsodium-wrappers": "^0.7",   // AES-256-GCM via sodium
  "ioredis": "^5",
  "sharp": "^0.33",
  "fluent-ffmpeg": "^2"
}

// platform adapters
{
  "twitter-api-v2": "^1.23",
  "facebook-nodejs-business-sdk": "*"   // pin after first install
}

// AI engine
{
  "@langchain/langgraph": "*",
  "@langchain/core": "*",
  "ollama": "*"                         // optional, for local
}

// apps/web (Next.js)
{
  "next": "^15",
  "react": "^19",
  "tailwindcss": "^3",
  "@radix-ui/themes": "*",              // or shadcn/ui generators
  "@tremor/react": "*",
  "recharts": "^2"
}

// payments
{
  "razorpay": "^2"
}
```

Versions to pin exactly during Phase 0 install — these are guidance only.

---

## Next step

1. **Decide the Postiz question.** My recommendation: greenfield (option 3) — minimal lock-in, full freedom.
2. Once decided, start **Phase 0** scaffolding using this dependency list.
3. In parallel: kick off Meta Business Verification (the long pole, per the spec).
