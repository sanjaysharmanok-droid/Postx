# 🐦 Phase 5 — Threads + X adapters

Status: **Complete + tested live (without real API keys for now).**

## What we actually had to build (vs spec)

Spec D5 calls for Threads + X adapters with:
- `PlatformAdapter` interface (connect, publish, fetchInsights, limits)
- Threads container → ~30s wait → `threads_publish` (250/day, public media URL)
- X v2 post; **link-post cost flag (URL = ~$0.20)** + **per-workspace monthly budget cap**
- Per-platform compose char limits (X 280, Threads 500, IG 2200)

**What Postiz already provides** (we inherit, no rewrite):
- `instagram.provider.ts`, `instagram.standalone.provider.ts`, `threads.provider.ts`, `x.provider.ts` — all four implement OAuth + publish via the same `ISocialMediaIntegration` interface
- Threads ~30s container wait, public-media-URL flow, 250/day limit
- X v2 client via `twitter-api-v2`

**What Postiz did NOT provide** (Phase 5 builds):
- ❌ X pay-per-use cost classification (link vs text)
- ❌ Per-workspace monthly X budget cap
- ❌ Cost surfacing in Compose UI
- ❌ Threads 250/day in our anti-ban rate-governor (spec C3)

So Phase 5 is basically the **X cost-aware layer** + plugging Threads/X into the gates we already built.

## Schema

| Model | Purpose |
| --- | --- |
| `XPostCost` | One row per X publish. Type (TEXT/LINK/READ), cost in micro-USD, monthBucket (YYYY-MM). Unique on `scheduledJobId`. |
| `XPostType` enum | TEXT / LINK / READ — used both at classification time and in cost lookups. |

Pricing constants centralised in `x-cost.ts` (in micro-USD = USD × 1e6):
- TEXT: 15,000 ($0.015)
- LINK: 200,000 ($0.20)
- READ: 5,000 ($0.005)

DB now has **77 tables**.

## New module: `x-cost/`

`libraries/nestjs-libraries/src/x-cost/x-cost.ts` exposes:

| Function | Behaviour |
| --- | --- |
| `classifyXPost(caption)` → `'TEXT' \| 'LINK'` | URL regex match: any `https?://...` → LINK |
| `estimateXCostMicroUsd(caption)` | Uses classifier + price table |
| `monthBucket(date)` → `'YYYY-MM'` | UTC year-month for spend bucketing |
| `XCostService.canSpendForCaption(orgId, caption)` | Checks `month spend + this post ≤ cap`. Returns `BudgetDecision`. |
| `XCostService.recordXPublish(...)` | Called from worker on successful X publish |
| `XCostService.monthBreakdown(orgId)` | Per-type counts + totals + remaining for the dashboard |

The cap is stored as an `AppConfig` key `X_MONTHLY_BUDGET_USD` at `ORGANIZATION` scope. Falls back to GLOBAL if the workspace doesn't have its own.

## Anti-ban integration

Per spec C3 the gate order is `spin → rights → rate → jitter → ramp → publish`. We add the X-budget gate **after spin** (because the spun caption may differ in URL content from the base) and **before persisting the job**:

```ts
if (/^x$|^twitter$/i.test(t.platform)) {
  const budget = await this._xCost.canSpendForCaption(orgId, caption);
  if (!budget.allowed) {
    holdReason = `x-budget (${budget.reason})`;
  }
}
```

Worker records the cost on successful publish:

```ts
if (/^x$|^twitter$/i.test(integration.providerIdentifier)) {
  await this._xCost.recordXPublish({ orgId, integrationId, scheduledJobId, caption, externalPostId });
}
```

So budget tracking is **automatic** for every X post pushed through our scheduling layer.

## Threads integration

Already covered by `rate-governor.ts` (`threads: 240` daily limit, conservative below the 250 platform cap). The Postiz threads provider already does container → ~30s wait → publish. No new code needed for Threads in this phase — the spec's Phase 5 work for Threads is just "wire it into the same fan-out", and that's done since Phase 4.

## API

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/x-cost/spend` | Current month breakdown + remaining cap |
| `POST` | `/x-cost/estimate` | Classify a caption + estimate cost (UI uses this for the live badge) |
| `GET` | `/x-cost/budget` | Get current cap (USD) |
| `POST` | `/x-cost/budget` | Set / clear cap (workspace-scoped) |

## UI

- New page `/x-cost` — **X spend dashboard**:
  - Month-to-date spend + cap progress bar (green / yellow / red at 80%/100%)
  - Cap setter (workspace owner)
  - Per-type breakdown table (count, average, total per TEXT/LINK)
- **Schedule form** (`/scheduling/new`) auto-shows a cost preview banner when any X account is selected:
  - Live `POST /x-cost/estimate` based on the current caption (draft or manual)
  - Workspace's month-to-date spend + remaining vs cap
  - "expensive" tag on LINK posts
- **Sidebar entry**: 💲 X Spend (between Account Health and the rest)

## Acceptance test results (live, this session)

```bash
# 1. Cost classifier
curl POST /x-cost/estimate {"caption":"Hello world..."}
→ {"type":"TEXT","costUsd":0.015,"hint":"Regular text/media post (~$0.015)."}

curl POST /x-cost/estimate {"caption":"Read more at https://example.com..."}
→ {"type":"LINK","costUsd":0.20,"hint":"This post contains a URL — X charges ~13× the regular rate (~$0.20). Consider removing the link or moving the link to a reply."}

# 2. Set workspace cap of $0.10
curl POST /x-cost/budget {"capUsd":0.10}
→ {"capUsd":0.10}

# 3. Schedule a LINK post on X (would cost $0.20, cap $0.10)
curl POST /scheduling/manual { caption with URL, target X account }
→ ScheduledJob row: status=HELD, holdReason="x-budget (Monthly X budget would be exceeded ($0.00 spent + $0.20 this post > $0.10 cap))"

# 4. Schedule a TEXT post on X (would cost $0.015, under cap)
curl POST /scheduling/manual { plain caption, target X account }
→ ScheduledJob row: status=PENDING

# 5. Frontend
GET /x-cost                 → 200 (X spend dashboard)
GET /scheduling/new         → 200 (cost banner appears when X account selected)
```

## Spec D5 acceptance map

| Spec criterion | Status |
| --- | --- |
| 🎯 Threads + X adapters | ✅ via Postiz inheritance + our cost layer |
| 🏗️ `PlatformAdapter` interface | ✅ Postiz `ISocialMediaIntegration` (we delegate via IntegrationManager) |
| 🏗️ Threads container → ~30s → threads_publish | ✅ Postiz |
| 🏗️ Threads 250/day limit | ✅ rate-governor (240, headroom) |
| 🏗️ Threads public media URL | ✅ Postiz |
| 🏗️ X v2 post | ✅ Postiz |
| 🏗️ X link-post cost flag (~$0.20) | ✅ classifier + UI badge |
| 🏗️ Per-workspace X budget cap | ✅ AppConfig + scheduler gate |
| 🖥️ Account cards per platform | ✅ Postiz launches page |
| 🖥️ Compose adapts per-platform char limits | ✅ already in `pipeline.ts` (caption agent) + `content-spinner.ts` (PLATFORM_CHAR_CEIL) |
| 🖥️ X cost-estimate badge | ✅ live, fires when X account selected |
| ✅ Threads + X live publish | ⏳ blocked on real keys (Meta App Review for Threads + X Developer credits) |
| ✅ X link-post warning + limit respect | ✅ verified live |
| 🧑‍💻 Operator action | Add Threads use-case in Meta app + create X Developer account + load credits |

## Operator next-step playbook

When Threads + X keys arrive:

```
1. Settings → Integrations → Threads card → enter THREADS_APP_ID + THREADS_APP_SECRET → Save → Test
2. Settings → Integrations → X card → enter X_API_KEY + X_API_SECRET → Save → Test
3. (recommended) /x-cost → set monthly cap (e.g. $50)
4. Restart backend → Hydrated env vars from AppConfig
5. Customer clicks "Connect Threads / X" → OAuth → done
6. Compose → schedule → fan-out includes Threads / X
```

## ➡️ Next

**Phase 6 — Team & invite-based onboarding.** This is the agency model: send an invite link to a friend / client → they run OAuth → their account lands in the inviter's workspace. Spec D6 + spec C2 (RBAC). Postiz already has invite flows we can extend.

Then **Phase 7 (Analytics)** and **Phase 8 (Billing/scale)**.
