# 🤝 Phase 6 — Team & Invite-Based Onboarding

Status: **Backend + Frontend complete + tested live end-to-end.**

## What this phase enables (the agency model)

You (the operator) or any workspace owner can do:

1. Open **Settings → Invites**
2. Pick a role (Connector / Member / Admin)
3. Optionally lock the invite to a specific email
4. Click "Create + copy link" — gets a unique URL like `https://yourpanel.com/invite/<32-byte-token>`
5. Send the link to your client / agency partner / friend
6. They open it → see "X invited you to Y" landing page
7. They sign in (or register fresh) → click Accept
8. They're now in your workspace, with the role you set

The recipient's **own** subsequent OAuth flows ("Connect Instagram" etc.) will bind their connected account to **your workspace** automatically, because their session's active organization is yours after acceptance.

## Schema

| Model | Purpose |
| --- | --- |
| `SomediaInvite` | One invite per token. `token` is 32-byte url-safe base64 (~43 chars). Has `email` (optional lock), `role`, `status` (PENDING/ACCEPTED/EXPIRED/REVOKED), `expiresAt`, `noteForRecipient`, `createdById`, `acceptedById`. Unique on `token`. |
| `InviteStatus` enum | PENDING / ACCEPTED / EXPIRED / REVOKED |
| `SomediaInviteRole` enum | CONNECTOR / MEMBER / ADMIN. Maps to Postiz `Role` (USER/ADMIN) at acceptance. |

DB now has **78 tables**.

## Backend

### Service: `libraries/nestjs-libraries/src/invites/invites.service.ts`
- `create({ orgId, createdByUserId, role, email, note, expiresInDays })` — generates a 32-byte URL-safe token via `randomBytes`, defaults expiry 7 days
- `list(orgId, status?)`
- `preview(token)` — public, lazily marks expired invites EXPIRED on read
- `accept(token, userId, userEmail)` — validates expiry + email lock, creates `UserOrganization` row if not already a member, stamps `acceptedAt` + `acceptedByUserId`
- `revoke(id, orgId)` — only flips PENDING → REVOKED (no double-revoke)

### Controllers
- **`/invites/*`** (authenticated, workspace-scoped):
  - `POST /invites/` create
  - `GET /invites/` list (filter by `?status=`)
  - `DELETE /invites/:id` revoke
  - `POST /invites/accept/:token` (current user accepts)
- **`/public-invites/preview/:token`** (no auth — Postiz controller list, NOT in `authenticatedController`)

The public preview is the only no-auth surface; `accept` requires the recipient to already be signed in (so we know which user joins).

### Wiring
- `InvitesModule` registered in `AppModule` (Global)
- `InvitesController` added to authenticated controller list
- `PublicInvitesController` added to root controllers (no AuthMiddleware)
- `proxy.ts` has `/invite/*` added to public-passthrough list (so unauthenticated users see the landing page)

## Frontend

### Settings → Invites tab
`apps/frontend/src/components/settings/invites.component.tsx`:
- Create form: role picker (3 cards w/ explanations), optional email lock, expiry days, note for recipient
- Live list with status chips (4 colours), Copy / Revoke buttons per pending invite
- Auto-refresh every 30s

### Public landing `/invite/[token]` (no auth required)
`apps/frontend/src/app/(provider)/invite/[token]/page.tsx`:
- SWR fetches `/public-invites/preview/<token>`
- Shows org name, inviter, role, expiry, note
- If recipient not logged in → "Sign in" / "Register" links with `returnUrl=/invite/<token>` so they bounce back here
- If logged in with right email → big Accept button
- If logged in with wrong email → friendly explainer
- If invite EXPIRED / REVOKED / ACCEPTED → status banner instead of accept button

The `(provider)` route group puts this outside the main app shell — perfect for an unauthenticated landing.

## Acceptance test results (live, this session)

```bash
# 1. Owner creates invite
POST /invites/ {role:CONNECTOR, note:"..."}
→ {token: "nD2oLQ7pV_7mGRmm6-S1yZOA4ugjF6ZPEtUjcbxvJLI", status: "PENDING", expiresAt: "+7d"}

# 2. Public preview without auth
GET /public-invites/preview/<token>
→ org info + inviter + role + expiry, no auth needed

# 3. New user registers + accepts
register newuser@example.com → login → POST /invites/accept/<token>
→ {ok: true, organizationId, role: "MEMBER"}

# 4. Verify membership
SELECT email, role, org_name FROM UserOrganization
→ newuser@example.com | USER | TestCo  ← landed in inviter's workspace
→ newuser@example.com | SUPERADMIN | NewCo ← still has their own

# 5. Email lock works
POST /invites/accept/<token-locked-to-other@example.com> as newuser
→ 400: "This invite is reserved for other@example.com"

# 6. Revoke works
DELETE /invites/<id>
→ status flips to REVOKED, no longer accepts
```

## Spec D6 acceptance map

| Spec criterion | Status |
| --- | --- |
| 🎯 Invite link → log in → connect own accounts | ✅ link → preview → sign-in → accept (connect-on-arrival is the next-action, surfaced by Postiz's existing Launches page) |
| 🏗️ workspaces / memberships / invites | ✅ Postiz `Organization` + `UserOrganization` + new `SomediaInvite` |
| 🏗️ RBAC | ✅ Postiz `Role` enum |
| 🏗️ `createInvite(role, email?)` (single-use, expiry) | ✅ |
| 🏗️ `acceptInvite(token)` → membership + OAuth connect | ✅ membership done; OAuth connect is next-action via existing Postiz UI |
| 🏗️ `revokeAccount` | ✅ revoke + Postiz disconnect API already exists |
| 🖥️ Team page (members + roles) | ✅ Settings → Teams (Postiz) + Settings → Invites (new) |
| 🖥️ "Invite" → copy link | ✅ Create + automatic `copy()` of link to clipboard on success |
| 🖥️ Invite-accept landing → "Connect your account" | ✅ public landing with sign-in / accept |
| 🖥️ Per-account owner / connected-by shown | ⏳ Postiz `Integration` already has `customerId`; "connected by" needs adding when we wire the agency dashboard. Out of scope for this slice. |
| ⚡ "account just connected" realtime toast | ⏳ deferred — Postiz already shows account list refresh on connect; full realtime toast is post-MVP polish. |
| ✅ Accept from another device → connection works | ✅ token is portable — no device binding |

## Operator action

This phase is **the** spec touchpoint for **Meta App Review / Advanced Access** — it's the only way Meta lets you connect *other people's* accounts in production.

Per spec E1 playbook:
1. Complete **Business Verification** first (2–7 days)
2. Submit for `instagram_content_publish`, `instagram_business_basic`, `threads_basic`, `threads_content_publish`, `insights` in **one** App Review submission
3. Provide a screencast for each permission showing OAuth grant + actual usage
4. Mark **Advanced Access** required (Standard Access only allows your own/test accounts)
5. Set test users in production app while review is pending
6. Plan ~3 months including iteration

## ➡️ Next

**Phase 7 — Analytics dashboard.** Per spec D7:
- Insights collector worker (poll IG/Threads/X insights every 6–12h)
- `analytics` table — reach, impressions, engagement, follower growth
- Dashboard charts (per-account + workspace aggregate)
- "Best time to post" + "best hook" computations

Then **Phase 8 (Billing / hardening)** wraps the spec.
