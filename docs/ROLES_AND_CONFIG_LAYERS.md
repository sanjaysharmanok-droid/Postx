# 🧑‍💼 Who sees what — roles, scopes, and config layers

This is the canonical doc for "who can edit/see which settings" in the panel. Two axes: **role** and **scope**.

## Roles (three layers)

| Role | Set how | What they manage |
| --- | --- | --- |
| **Platform super-admin** = the SaaS operator (you) | `User.isSuperAdmin = true` (DB flag, set once during deploy). | Platform credentials (Meta App, X keys, AI keys, SMTP, Razorpay), system config, App Review submissions, infrastructure. |
| **Workspace owner** = customer who created their org | `UserOrganization.role = 'SUPERADMIN'` for their org. Auto-set when they sign up and create their first workspace. | Their own team, billing, brand voice, posting time windows, optionally BYOK AI keys. |
| **Workspace member** | `UserOrganization.role = 'USER' \| 'ADMIN'` | Compose, schedule, view analytics scoped to their workspace. |

> ⚠️ **`User.isSuperAdmin` (platform) and `UserOrganization.role = 'SUPERADMIN'` (workspace) are different things.** The first is "you, the SaaS owner." The second is "owner of one customer workspace."

## Config scopes

Stored in `AppConfig` table (`scope` enum):

| Scope | Who writes | Who reads | Examples |
| --- | --- | --- | --- |
| `GLOBAL` | platform super-admin only | the runtime (every workspace inherits) | `META_APP_ID`, `META_APP_SECRET`, `X_API_KEY`, `OPENROUTER_API_KEY` (your shared key), `R2_*`, `SMTP_*`, `RAZORPAY_KEY_ID` |
| `ORGANIZATION` | workspace owner | only that workspace | `OPENROUTER_API_KEY` (customer BYOK if they want to pay their own AI bill), brand voice, posting windows |

When `getConfig(key, { scope: ORGANIZATION, organizationId })` is called, the service falls back to `GLOBAL` if no org-scoped row exists. This means: **customers automatically use your platform key, and only override it if they explicitly add their own.**

## UI visibility (Settings → tabs)

Computed by `apps/frontend/src/components/layout/settings.component.tsx`:

| Tab | Shown to |
| --- | --- |
| Global Settings (profile/timezone) | everyone |
| **Integrations** (platform credentials) | **platform super-admin only** (`user.isSuperAdmin === true`) |
| Teams | workspace owners on team-tier plans |
| Webhooks / Auto Post / Sets / Signatures | tier-gated |
| Developers (API keys) | tier-gated, general mode only |
| Approved Apps | everyone |

## What customers see vs what you see

**Customer (workspace owner) workflow:**
1. Sign up → enter the panel
2. Click **Connect Instagram** → OAuth redirect → connect their account
3. Compose a post → AI generates → schedule → publish
4. View analytics

They never see, type, or know about your Meta App ID. The OAuth handshake uses your operator-set GLOBAL credentials transparently.

**Operator (you) workflow:**
1. Deploy the panel, set `MASTER_ENCRYPTION_KEY` env var
2. Set `User.isSuperAdmin = true` for your account (one-time, via SQL or first-run wizard)
3. Open **Settings → Integrations**
4. Enter Meta App ID/Secret, X keys, OpenRouter key, R2 bucket, SMTP, Razorpay key — all encrypted, all behind a "Test connection" button
5. Customers can now connect their accounts; the platform is live

## Promoting yourself to platform super-admin

In dev:
```bash
docker exec postiz-postgres psql -U postiz-local -d postiz-db-local \
  -c "UPDATE \"User\" SET \"isSuperAdmin\" = true WHERE email = 'YOUR_EMAIL';"
```

In production:
```sql
UPDATE "User" SET "isSuperAdmin" = true WHERE email = 'you@yourcompany.com';
```

Then **log out and log back in** so the JWT cookie picks up the new flag.

> Future enhancement: a first-run setup wizard that auto-promotes the very first signup. For now, manual SQL is the safest path.

## Why the backend gates this even if the UI does

The frontend hide is a UX decision; the backend authorization is the security boundary. In `apps/backend/src/api/routes/app-config.controller.ts`:

```ts
private resolveScope(user: User, requested?: string): AppConfigScope {
  if (requested === 'GLOBAL') {
    if (!user?.isSuperAdmin) throw new HttpException('Forbidden: GLOBAL scope is super-admin only', 403);
    return AppConfigScope.GLOBAL;
  }
  return AppConfigScope.ORGANIZATION;
}
```

So even if a curious customer crafts a direct API call, the backend returns 403. Defense in depth.
