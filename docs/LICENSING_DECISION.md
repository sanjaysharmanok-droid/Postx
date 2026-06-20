# 📜 Licensing Decision

**Date:** 2026-06-19
**Decision:** **Option 1 — Accept AGPL-3.0** for the entire project.
**Implication:** the panel ships as **open source** under AGPL-3.0, the same license as our base, **Postiz**.

## Why this works

- Saves ~3–6 weeks vs. greenfield (Postiz already has scheduling, multi-account, AI editor, team-invite).
- Standard, proven model: Plausible, Mastodon, Nextcloud, Postiz itself, all do hosted-SaaS-on-AGPL successfully.
- Our moat shifts from "secret code" to **hosted convenience + brand + support + the Anti-Ban Engine running on our infrastructure with our continually-tuned heuristics**.

## What we must do (compliance)

1. Keep `LICENSE` (AGPL-3.0) at repo root — done.
2. Keep upstream attribution in `NOTICE.md` — done.
3. Preserve copyright headers in any files we copy/modify from Postiz.
4. **In production deployment**, expose a "Source code" link in the UI footer that points to the public repo of the running version (AGPL §13). When we ship a build, the link points to the commit/tag actually deployed.
5. Any contributions accepted from third parties should be CLA-free or under AGPL-3.0 to keep relicensing options open (consider a DCO instead of CLA).
6. Don't accept code from incompatible licenses (e.g. proprietary, CDDL, EPL-1.0) into the same compilation unit.

## Business model that fits AGPL

- **Hosted SaaS (primary):** users pay for managed hosting, uptime, updates, anti-ban heuristics that we tune, AI-credit pass-through.
- **Self-hosted (free):** anyone can run the source themselves; gives us community + contribution flow.
- **Enterprise add-ons / dual license (optional, later):** if specific customers need closed-source extensions, sell them a commercial license to those modules. Keep core AGPL.
- **Anti-ban heuristics as a subscription feature:** the heuristics live in code (AGPL), but the **tuning data + threat-intel feed** is a separate service we operate (not subject to AGPL).

## What changes in the docs

- `MASTER_BUILD_SPEC.md` — Part B3 reference to "verify license" → resolved (AGPL accepted).
- `README.md` — add license badge + AGPL note.
- All source files we add — include SPDX header `SPDX-License-Identifier: AGPL-3.0-or-later`.

## Next step

Phase 0 begins by cloning Postiz as the base, then layering our 4 custom modules:
1. AI Engine (`packages/ai-engine`)
2. Multi-tenant / Invite (extending Postiz's existing team support)
3. Anti-Ban layer (`packages/anti-ban`)
4. Admin-Config (`packages/config`)
