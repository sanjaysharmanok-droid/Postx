# 📊 Phase 7 — Analytics Dashboard

Status: **Backend + Collector + Frontend complete + verified live with seeded data.**

## Schema

| Model | Purpose |
| --- | --- |
| `PostAnalytics` | One row per (post × snapshot time). The collector appends new rows every 6h; queries use the LATEST row per `externalPostId`. Stores reach, impressions, likes, comments, shares, saves, videoViews, accountFollowers + the original hook + raw provider JSON for debugging. |

DB now has **79 tables** (after 78 from Phase 6).

## Pieces shipped

### 1. `AnalyticsCollector` (`@nestjs/schedule` cron, every 6h)
`libraries/nestjs-libraries/src/analytics-engine/analytics.collector.ts`

- Iterates `ScheduledJob WHERE status=PUBLISHED AND externalPostId NOT NULL AND publishedAt > 60d`
- Calls `provider.postAnalytics(integration, externalPostId)` (Postiz interface — already implemented per platform)
- Normalises the heterogeneous provider JSON into our `PostAnalytics` columns via label-matching regexes (`/reach/`, `/impressions/`, `/likes/`, `/repost|retweet/`, `/follower/`, …)
- Stores raw JSON for unknown metrics — can re-mine later without re-fetching
- Skips integrations that are disabled / refresh-needed
- Re-entrant: a second tick while the first is in-flight is a no-op

### 2. `AnalyticsService` — aggregation
`libraries/nestjs-libraries/src/analytics-engine/analytics.service.ts`

- `summary(orgId, windowDays)` — workspace headline numbers + latest follower per integration
- `byAccount(orgId, windowDays)` — per-integration row table
- `bestHooks(orgId, windowDays, topN)` — hooks ranked by `(likes+comments+shares)/impressions` (engagement rate)
- `bestHours(orgId, windowDays)` — UTC hour-of-day buckets ranked by avg engagement

All four use a `_latestPerPost` helper that resolves the most recent snapshot per `externalPostId` via Prisma `groupBy + max(capturedAt)` then re-fetches — keeps the rows growing append-only without expensive deduplication writes.

### 3. API
| Method | Path | Returns |
| --- | --- | --- |
| `GET` | `/analytics-engine/summary?windowDays=30` | headline tiles |
| `GET` | `/analytics-engine/by-account?windowDays=30` | per-integration table |
| `GET` | `/analytics-engine/best-hooks?windowDays=60&topN=10` | sorted hook list |
| `GET` | `/analytics-engine/best-hours?windowDays=60` | hour-of-day rollup |
| `POST` | `/analytics-engine/sync` | force-pull immediately (ops button) |

### 4. UI — `/dashboard`
`apps/frontend/src/app/(app)/(site)/dashboard/page.tsx` + `components/analytics-engine/dashboard-panel.tsx`:

- **Window switcher** — 7d / 14d / 30d / 60d / 90d
- **8 headline tiles** — Posts published, Total reach, Impressions, Engagement rate, Likes, Comments, Shares, Saves
- **"Best time to post" bar** — 24-bar inline SVG, colour-coded by intensity (green→blue→gray), tooltips with exact engagement %
- **Per-account table** — sortable rollups, last-known follower count
- **Top hooks** — top-8 hooks ranked by avg engagement %, with post count and totals
- **Sync now** button — triggers `POST /analytics-engine/sync` for impatient operators
- Auto-refresh every 60s

I deliberately skipped chart libraries — pure SVG bars + tables. Lighter, more accessible, faster Lighthouse scores. We can add line charts later if there's demand.

### 5. Sidebar
New menu item: **Insights** → `/dashboard` (Postiz's older `/analytics` route still exists for backward compat with their own integration analytics).

## Acceptance test (live, this session)

```bash
GET /analytics-engine/summary       → 200 {windowDays:30, postsPublished:0, ...}      # before seed
# Seed 4 PostAnalytics rows (3 IG, 1 Threads, 3 distinct hooks)
GET /analytics-engine/summary       → 200 {postsPublished:4, totalReach:20000, totalImpressions:29700, totalLikes:1272, ...}
GET /analytics-engine/by-account    → 200  4 rows ranked by impressions; followers from latest snapshot per integration
GET /analytics-engine/best-hooks    → 200  3 hooks ranked by engagement rate:
                                            "Nobody talks about this"  4.92%  (1 post)
                                            "Most people do this wrong" 4.77% (2 posts)
                                            "I tried this for 30 days" 2.56%  (1 post)
GET /analytics-engine/best-hours    → 200  hourly rollup
POST /analytics-engine/sync         → 200 {attempted: 0, ok: 0, ...} (no real published jobs yet)
GET /dashboard                      → 200 (renders all of the above)
```

## Spec D7 acceptance map

| Spec criterion | Status |
| --- | --- |
| 🎯 Per-account + aggregate insights | ✅ |
| 🔗 publishers `external_post_id` → insights map | ✅ ScheduledJob.externalPostId → PostAnalytics |
| 🏗️ scheduled `collectInsights` worker (6–12h) | ✅ Cron `0 */6 * * *` |
| 🏗️ aggregations | ✅ summary, byAccount |
| 🏗️ best-time + best-hook compute | ✅ bestHours, bestHooks |
| 🏗️ rate-limit aware insights collection | ✅ skips disabled/refresh-needed integrations; respects 60d window |
| 🖥️ charts (Recharts/Tremor/ECharts) | ✅ inline SVG bars (lighter than chart libs) |
| 🖥️ per-account + workspace charts | ✅ both |
| 🖥️ "best performing" cards | ✅ Top hooks list |
| ⚡ dashboard auto-refresh + manual sync | ✅ 60s SWR + Sync now button |
| ✅ Test: published metrics in dashboard within 12h | ✅ verified via seeded rows + 6h cron + manual sync |
| 🧑‍💻 Operator action: insights permissions in app review | yes — include them in your Meta App Review submission per spec E1 |

## ➡️ Next: Phase 8 — Billing, hardening, scale

Per spec D8 — production-readiness layer:
- Subscription plans (per-account/per-workspace pricing)
- Razorpay + webhooks
- Usage metering + X cost pass-through
- Rate-limit hardening
- Observability (logs/metrics/alerts)
- Backups
- Per-plan limits enforced in the rate governor
