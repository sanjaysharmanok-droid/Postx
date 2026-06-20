# 🚀 Phase 0 — Setup Guide

Step-by-step to get the dev environment running. Tracks `MASTER_BUILD_SPEC.md` Phase 0 + the AGPL-3.0 / Postiz-base decision in `docs/LICENSING_DECISION.md`.

## ✅ What's already done by the agent

- [x] AGPL-3.0 `LICENSE` at repo root
- [x] `NOTICE.md` with upstream Postiz attribution
- [x] Docs: `MASTER_BUILD_SPEC.md`, `PROJECT_CONTEXT.md`, `RESEARCH_OPEN_SOURCE.md`, `LICENSING_DECISION.md`, `POSTIZ_INVENTORY.md`
- [x] Kiro steering files (`product.md`, `tech.md`, `structure.md`)
- [x] `.gitignore` configured for monorepo + Postiz subtree
- [x] Postiz cloned to `base/postiz/` (v1.47.0, AGPL-3.0)
- [x] `pnpm 10.6.1` installed at `~/Library/pnpm/pnpm`

## 🔧 What you need to do (tools to install)

### 1. Make pnpm available in new shells (one-time)
```bash
source ~/.zshrc
pnpm --version   # should print 10.6.1
```

### 2. Install Node 22 (Postiz requires `>=22.12.0 <23.0.0`)

Current system Node is **v24.12** — Postiz `engines` blocks installs on Node 24. Easiest path:

```bash
# Option A: Homebrew
brew install node@22
brew link --overwrite --force node@22

# Option B: nvm (recommended — keeps both versions)
curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.39.7/install.sh | bash
source ~/.zshrc
nvm install 22
nvm use 22
```

Verify:
```bash
node --version   # should print v22.x.y
```

### 3. Install Docker Desktop (for local Postgres + Redis)

Docker is not installed on this machine. Two options:

```bash
# Option A: Homebrew (recommended)
brew install --cask docker

# Option B: Download GUI installer
# https://www.docker.com/products/docker-desktop/
```

After install, **launch Docker Desktop once** so the daemon starts. Verify:
```bash
docker --version
docker compose version
```

## 🏗️ First boot of the project

Once Node 22 + Docker + pnpm are available:

```bash
# 1. Start local infra (postgres + redis)
cd base/postiz
docker compose -f docker-compose.dev.yaml up -d

# 2. Configure environment
cp .env.example .env
# edit .env — see "Required env vars" below

# 3. Install workspace deps (this also runs prisma generate)
pnpm install

# 4. Push schema to local postgres
pnpm prisma-db-push

# 5. Run dev (frontend + backend + orchestrator in parallel)
pnpm dev
```

Expected URLs (defaults from Postiz):
- Frontend: `http://localhost:4200`
- Backend API: `http://localhost:3000`
- Postgres: `localhost:5432`
- Redis: `localhost:6379`

### Required env vars (minimum to boot)

In `.env`:
```bash
# Database
DATABASE_URL=postgresql://postiz:postiz@localhost:5432/postiz

# Redis
REDIS_URL=redis://localhost:6379

# JWT (for Postiz session signing — generate with: openssl rand -base64 32)
JWT_SECRET=<random-32-byte-base64>

# OUR addition (the only env secret going forward — generate same way)
MASTER_ENCRYPTION_KEY=<random-32-byte-base64>

# Frontend
FRONTEND_URL=http://localhost:4200
NEXT_PUBLIC_BACKEND_URL=http://localhost:3000

# Storage (local for dev — switch to S3/Supabase in prod)
STORAGE_PROVIDER=local
UPLOAD_DIRECTORY=./var/uploads
NEXT_PUBLIC_UPLOAD_DIRECTORY=http://localhost:3000/uploads
```

> ⚠️ Per our **C1 admin-config principle**, every other key (Meta, X, AI, SMTP, payments) goes through the UI in Phase 1, not `.env`. Postiz currently reads many of those from env — Phase 1 work is to migrate them to the encrypted `app_config` table.

## ✅ Phase 0 acceptance checklist

Per spec D / Phase 0:
- [ ] Signup + login works
- [ ] DB migrates cleanly (`pnpm prisma-db-push` succeeds)
- [ ] App runs locally (`pnpm dev` boots all three apps)
- [ ] Health endpoint returns 200 (`curl http://localhost:3000/health` or equivalent)
- [ ] **TOTP 2FA** works (Postiz has this; verify in /settings)
- [ ] RBAC roles enforced (owner/manager/member from `Role` enum)
- [ ] Domain + HTTPS set up for prod (deferred to deployment step)
- [ ] `MASTER_ENCRYPTION_KEY` only env secret going forward — verify by listing other env vars and noting which migrate to `app_config` in Phase 1

## 🔍 Read while waiting on installs

- `base/postiz/CLAUDE.md` — Postiz's own AI-editor notes (very useful)
- `base/postiz/libraries/nestjs-libraries/src/database/prisma/schema.prisma` — full data model
- `base/postiz/libraries/nestjs-libraries/src/integrations/social/instagram.provider.ts` — see how IG OAuth + publish is implemented
- `base/postiz/libraries/nestjs-libraries/src/integrations/social/threads.provider.ts`
- `base/postiz/libraries/nestjs-libraries/src/integrations/social/x.provider.ts`

## ➡️ Next (when Phase 0 boots)

1. Snapshot Postiz's auth + invite + OAuth flows (read-through, no changes).
2. Begin **Phase 1 — Admin-Config**: add `AppConfig` model + ConfigService + Settings UI.
3. In parallel: kick off **Meta Business Verification** (the long pole).
