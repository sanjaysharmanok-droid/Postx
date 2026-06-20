# Tech Stack

## Reference implementation
- **Monorepo:** NX / Turborepo (web + api + workers in one repo)
- **Web:** Next.js (React) + Tailwind + shadcn/ui
- **API:** NestJS (Node) — Postiz-compatible, modular
- **DB/ORM:** PostgreSQL + Prisma (Supabase) with Row-Level Security
- **Queue:** BullMQ + Redis (Upstash) — scheduling, retry, jitter
- **AI text:** OpenRouter / Ollama / vLLM (cost-aware routing)
- **AI image:** Flux / SDXL via ComfyUI / fal.ai
- **AI orchestration:** LangGraph / CrewAI (multi-agent pipeline)
- **Storage:** S3 / Supabase Storage + CDN (public media URLs)
- **Auth:** Better-Auth / Lucia / NextAuth (+ TOTP 2FA)
- **Secrets:** encrypted `app_config` in DB + libsodium/AES-256-GCM
- **Payments:** Razorpay / Cashfree
- **Deploy:** Docker + Railway/Render/GCP

## Base repo strategy
Fork **Postiz** (`gitroom/postiz-app`) — same stack, with scheduling + multi-account + AI editor + team-invite already built. Merge 4 custom modules: AI Engine, Multi-tenant/Invite, Anti-Ban layer, Admin-Config.

> **Verify the LICENSE of the exact commit you fork** (Apache-2.0 vs AGPL-3.0 — AGPL has SaaS source-share implications).

## Crypto / secrets rules
- Only `MASTER_ENCRYPTION_KEY` (32-byte) lives in env.
- All other keys stored encrypted (AES-256-GCM) in `app_config`, decrypted at runtime via the config service.
- Tokens encrypted in `social_accounts` (`access_token_enc`, `refresh_token_enc`).
- Never log or send secrets to the frontend.

## Platform specifics
- **Instagram:** Business/Creator accounts; flow = createMediaContainer → poll status until FINISHED → publishMedia; ~100 posts/24h; needs public media URL.
- **Threads:** container → ~30s wait → threads_publish; 250 posts/24h; public media URL required.
- **X v2:** OAuth 2.0; 280 chars; pay-per-use — detect link posts (~$0.20) and enforce per-workspace budget cap.

## Common commands (once scaffolded)
- Local infra: `docker-compose up` (postgres + redis)
- DB migrate: `prisma migrate dev`
- Use `--run` (not watch) for one-shot test runs.
