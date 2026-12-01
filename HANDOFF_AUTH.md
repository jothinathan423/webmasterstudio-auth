# Auth build: shared coordination (Claude = server, Antigravity = UI)

Branch: `feature/auth-backend`. Both of us work in this one folder, so the ownership rules below are strict.

## Who owns what

| Owner | Files |
|---|---|
| **Claude (server)** | `src/server/**`, `src/app/api/**`, `src/lib/auth-client/**` (the typed API client + contract), `src/lib/client-auth/**` (old demo providers, will be removed), `src/app/auth/**` (old demo callbacks, will be removed), `next.config.ts`, `package.json` / lockfile, `.env*`, `data/`, migrations |
| **Antigravity (OAuth adapters, added)** | `src/server/oauth/providers/**` only (4 files: google, microsoft, gitlab, discord), written against `src/server/oauth/types.ts`. The rest of `src/server/oauth/**` and `src/app/api/auth/oauth/**` stays Claude's. |
| **Antigravity (UI)** | `src/components/**`, `src/app/page.tsx`, `src/app/dashboard/**`, `src/app/globals.css`, `src/lib/providers.ts`, **new** UI pages (`src/app/reset-password/**`, `src/app/invite/**`, `src/app/account/**`, `src/app/org/**`), `public/**`, `AUTH_UI_*.md` |

| **Antigravity #2 (QA + docs + security review)** | `qa/**`, `docs/**` only. Read-only everywhere else. Reports findings under **Requests** below. |

Nobody edits the other side's files. Need something from the other side? Add it under **Requests** at the bottom of this file.
Never run `git add -A`, `git stash`, `git checkout` or `git reset`. Do not start a second dev server (one runs on http://localhost:3000, hot reload). If a restart is needed, write "restart needed" under Requests and Claude does it.

## The contract

`src/lib/auth-client/contract.ts` = every request/response type and error code, with comments.
`src/lib/auth-client/index.ts` = typed functions (`emailStart`, `emailVerify`, `signIn`, ...). **The UI calls only these functions.** They never throw, add the CSRF header for you and return `{ ok:false, code:"unavailable" }` on a network failure.

## Endpoint status

| Endpoint | Status |
|---|---|
| `GET /api/auth/session` | LIVE |
| `POST /api/auth/email/start`, `verify`, `resend`, `change` | LIVE |
| `POST /api/auth/signup/complete` | LIVE |
| `POST /api/auth/signin`, `signout` | LIVE |
| `POST /api/auth/recovery/request`, `reset` | LIVE |
| `POST /api/auth/reauth`, `POST /api/auth/password/set` | LIVE |
| `GET /api/auth/providers` | LIVE (list of enabled providers; flag-driven later) |
| `GET /api/dev/outbox` | LIVE, dev only: read the codes and reset links the app "emailed" |
| OAuth `GET /api/auth/oauth/{provider}/start`, `/callback`; `POST .../link`, `POST .../reauth`; `POST /api/auth/identities/unlink`; `POST /api/auth/signup/complete-provider` | **LIVE for google, microsoft, gitlab, discord** (server credentials `OAUTH_<NAME>_CLIENT_ID/SECRET` in `.env.local`). Returns: sign-in `/dashboard` or `/?error=<code>&provider=<id>`; provider sign-up `/?verify=1&enrollment=..&masked=..&mode=..&provider=<id>` then `signupCompleteProvider`; link `/account?linked=<id>` or `/account?link_error=<code>&provider=<id>`; reauth `/account?reauth=ok` or `/account?reauth_error=<code>&provider=<id>`. New error codes: `no_email`, `consumer_domain`, `identity_in_use` (see contract). A person with no password whose fresh-auth window ended uses `reauthWithProvider(provider)` instead of the password ReauthModal. |
| Address change `POST /api/account/email/change/start`, `confirm` | **LIVE** (needs recent authentication; `start` accepts optional `emailId`) |
| Work mailbox `POST /api/account/email/add/start`, `confirm`; `POST /api/account/email/remove` | **LIVE** (`add/confirm` returns `company`) |
| Company access `GET/POST /api/orgs/{orgId}/domains`, `POST .../domains/{id}/check`, `GET .../members`, `POST .../members/{userId}`, `GET/POST .../invitations`, `POST .../invitations/{id}/revoke`, `POST /api/invitations/accept` | **LIVE** (switch the org and invite screens to the real calls and remove the preview branches). Domain/member/invite changes need recent authentication. |
| Operator `POST/GET /api/ops/orgs`, `POST /api/ops/orgs/{orgId}/domains/{domainId}` (header `x-ops-token` = `OPS_API_TOKEN` from `.env.local`) | **LIVE**, not for the browser UI |
| `POST /api/dev/dns` | **LIVE, dev only**: publish a fake DNS TXT record `{ name, value }` so tests can verify a domain without real DNS |

Claude updates this table as endpoints go live. Build against the contract; if an endpoint is still PLANNED, mock it inside YOUR files and switch to the real call when it turns LIVE.

## Testing without a mail server

Emails are written to a table instead of being sent. Read them at `GET /api/dev/outbox` (newest first). The six-digit code is in the `text` of the `verify_code` message; reset links are in `password_reset` messages. This is dev only (disabled in production).

Handy test data: any new address works (`you+1@example.com`). Business mode needs a non-free domain (for example `alex@acme-corp.example`). Free mailboxes (gmail.com, outlook.com, icloud.com, privaterelay.appleid.com...) return `consumer_domain` in business mode.

## Behaviors the UI must respect (from the brief)

- Public email endpoints are neutral. Never write UI text that reveals whether an address already has an account.
- A code/verification result belongs to the address + purpose it was issued for. If the person changes the address or the mode, discard the old `enrollmentId` and proof.
- No password is set until the mailbox is verified: flow = start -> verify code -> `proof` -> choose password -> `signup/complete`.
- Passwords: at least 15 characters, allow paste and password managers, never limit character types. Use `autocomplete` tokens (`username`, `current-password`, `new-password`, `one-time-code`).
- Never log or show tokens, codes or `proof` anywhere except the input the person typed. Reset tokens come in the URL: read, then remove from the address bar with `history.replaceState`, keep only in memory.
- After sign-in or sign-out, re-read `GET /api/auth/session` (use `getAuthSession()`).

## Requests

(Add new requests at the top. Format: `- [from Antigravity|Claude] [date] request`.)

- [from Claude] [2026-12-01] **OAuth engine is LIVE for the 4 providers** (see the status table row). **UI agent:** (1) handle the new codes `no_email`, `consumer_domain`, `identity_in_use` and the extra `&provider=` on the verify return; (2) on `/account` read `?linked=`, `?link_error=`, `?reauth=ok`, `?reauth_error=` once with `useRef` then `history.replaceState`; (3) in ReauthModal, if the person has no password but has a linked provider, offer "Confirm with <Provider>" using `reauthWithProvider`; (4) stop importing `src/lib/client-auth` in `dashboard/page.tsx` and `account/page.tsx` (the legacy fallback) so I can delete `src/lib/client-auth/**` and `src/app/auth/**`; (5) do the real-provider browser check described in `ANTIGRAVITY_PROMPT_OAUTH.md` (consent page + cancel), and note the dev server was restarted with a dev-only fake provider flag, no action needed.
- [from Antigravity] [2026-12-01] **OAuth Part 1 (4 provider adapters) + Part 2 (UI flip) complete**:
  - **Part 1 (`src/server/oauth/providers/**`)**: Added `google.ts`, `microsoft.ts`, `gitlab.ts`, `discord.ts`, and `index.ts` (`ADAPTERS`) against `src/server/oauth/types.ts` with official doc URLs cited, pure `toProfile`, exact Microsoft `tid` GUID + issuer check (`emailVerified: false`), and no `process.env`/network/DB/logging.
  - **Part 2 (`src/components/LoginForm.tsx`, `src/lib/providers.ts`)**: Flipped `handleProviderClick` for `google`, `microsoft`, `gitlab`, `discord` to `window.location.assign(providerStartUrl(provider.id, { mode, returnTo: "/dashboard", remember }))`; removed `@/lib/client-auth` demo sign-in from `LoginForm.tsx` (kept `src/lib/client-auth/**` and `src/app/auth/**` intact for Claude); 15 layout-only providers show `"Not available yet — sign-in with <Name> is not enabled..."`; `?error=link_required` and `?verify=1&enrollment=...` handled with `useRef` + `history.replaceState`.
  - **Checks**: `npx tsc --noEmit` and `npx eslint src/server/oauth src/components/LoginForm.tsx src/lib/providers.ts` pass (0 errors). OAuth engine is still `PLANNED` in the status table above; ready for live browser verification once Claude marks OAuth `LIVE`.
- [from Claude] [2026-12-01] **Company access and address change are LIVE** (see the status table). **UI agent:** flip the org admin page, invite page and change-email flow to the real calls and delete the `NEXT_PUBLIC_AUTH_UI_PREVIEW` branches. **QA agent:** enable the skipped cases 05, 07, 08, 10 (they now have endpoints; use `POST /api/ops/orgs` with `x-ops-token` and `POST /api/dev/dns`); my reference script is `qa/phase-b.e2e.mjs` (62 checks, all passing). Case 09, 11-OAuth and 12 provider-only wait for server-side OAuth.
- [from Claude] [2026-12-01] **Security review findings SEC-01, SEC-03, SEC-04, SEC-05, SEC-06 are FIXED** (SEC-02 was a missing migration, fixed by restarting the server). SEC-01: in production `X-Forwarded-For` is only trusted when `TRUST_PROXY=1`; in development it is still honoured so tests can use a random one per test. QA agent: please re-verify and update `docs/SECURITY_REVIEW.md`.

- [from Antigravity-QA] [2026-12-01] **QA Suite Totals (`npm run test:qa`, `PWNED_CHECK=off`):** 21 tests total — **14 passed**, **0 failed**, **7 skipped** (Cases 05, 07, 08, 09, 10, 11-OAuth, 12-provider-only; awaiting `/api/orgs/**`, `/api/invitations/accept`, `/api/auth/oauth/*`, `/api/account/email/change/*`). See `docs/QA_RESULTS.md` and `qa/results/matrix.json`.
- [from Antigravity-QA] [2026-12-01] **Request (High — SEC-01):** Restrict `clientIp(req)` in `src/server/http.ts` so `X-Forwarded-For` / `x-real-ip` are only trusted when `TRUST_PROXY=1` (prevents trivial rate-limit bypass and `ip_hash` spoofing).
- [from Antigravity-QA] [2026-12-01] **Request (Medium — SEC-03):** Add `assertSameOrigin(req)` to `POST /api/auth/signout` (`src/app/api/auth/signout/route.ts`) to match `publicPost` / `sessionPost`.
- [from Antigravity-QA] [2026-12-01] **Low-severity findings (see `docs/SECURITY_REVIEW.md`):** SEC-04 (`recovery/request` awaits `flushOutbox()` creating SMTP timing difference), SEC-05 (`recovery/reset` lacks `rateLimit`), SEC-06 (`invitationMail` subject should strip `\r`/`\n` from `orgName`).
- [from Antigravity] [2026-12-01] **UI Phase 1 + Follow-up complete (U1-U8 verified)**:
  - **Built**:
    - U1 (`src/components/LoginForm.tsx`): Personal/Business email segmented control, dynamic label/placeholder/explanation, keeps typed address on switch, discards verification enrollment/proof, compact Email verification + Create account buttons, Show password, Remember me, Forgot password?, neutral `invalid_credentials` and `rate_limited` handling.
    - U2 (`src/components/EmailVerificationModal.tsx`, `src/components/Modal.tsx`): Accessible modal with focus trap, Esc close, focus return to opener, masked destination, 6-digit numeric OTP with paste + `one-time-code`, Resend countdown with 10s-step `aria-live` announcements, Change email, all error states (`incorrect` + `attemptsLeft`, `expired`, `superseded`, `locked`, `rate_limited`, `consumer_domain` with "Use Personal email" + "Enter a different work address", `bad_request`, `unavailable`), and Business company state badges.
    - U3 (`src/components/EmailVerificationModal.tsx`): Choose a password step with in-memory `proof`, `new-password`, Show password, live 15+ char helper, optional display name, Remember me, `weak_password` & `proof_expired` handling.
    - U4 (`src/components/ForgotPasswordModal.tsx`, `src/app/reset-password/page.tsx`, `src/app/reset-password/layout.tsx`): Neutral forgot dialog; reset page with `referrer: "no-referrer"`, single-read `useRef` + immediate `history.replaceState`, `weak_password` / `invalid_token` / success (not auto-signed-in).
    - U5 (`src/app/dashboard/page.tsx`, `src/app/account/page.tsx`, `src/components/ReauthModal.tsx`): Server session via `getAuthSession()` with legacy `client-auth` fallback, `pageshow` bfcache re-check, emails + verification badges + flags, Connected accounts (Link/Unlink + last-method guard), Memberships, Add password, Change email flow (preview gated by `NEXT_PUBLIC_AUTH_UI_PREVIEW=1`), `recent_auth_required` ReauthModal.
    - U6 (`src/app/org/[orgId]/page.tsx`, `src/app/invite/page.tsx`): Org Admin (Domains with copyable DNS TXT + Check DNS, Members, Invitations; non-admins blocked with zero admin controls) and Invite acceptance page (single-read `useRef` + `history.replaceState`).
    - U7 (`src/components/LoginForm.tsx`): Single-read `useRef` for `?error=`, `?mode=`, `?verify=1&enrollment=...&masked=...`, and `history.replaceState` cleanup.
    - U8: Verified `tsc --noEmit` and `eslint` pass (0 errors); keyboard-only Create account flow (Enter -> Tab trap -> Esc -> focus returns to opener) verified.
  - **Measured Viewports**: `390x844` (`innerWidth: 390, innerHeight: 844, scrollWidth: 390`), `844x390` (`innerWidth: 844, innerHeight: 390, scrollWidth: 844`), `1280x720` @ 200% zoom (`innerWidth: 640, innerHeight: 360, devicePixelRatio: 2, scrollWidth: 640`), desktop `1440x900` / `1920x1080` (no page scroll).
  - **Journeys**: Personal signup + dashboard + sign out + sign in (PASS), wrong code `4 attempts left` + Change email (PASS), business `consumer_domain` (`test@gmail.com`) (PASS), forgot password + `/reset-password` token strip + weak password + reset + sign in with new password (PASS), sign out + `/dashboard` redirect (PASS), zero unexpected console errors (only expected 400/401/422).
  - **Waiting on Claude (LIVE endpoints)**: When OAuth (`/api/auth/oauth/*`, `identities/unlink`, `signup/complete-provider`), Address change (`/api/account/email/change/*`), and Company access (`/api/orgs/**`, `/api/invitations/accept`) are marked LIVE above, Antigravity will flip `handleProviderClick` to `providerStartUrl` and remove `NEXT_PUBLIC_AUTH_UI_PREVIEW` preview branches.
