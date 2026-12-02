# WebMasterStudio Authentication: Handbook

A plain-language guide to what has been built, what each part does, how to run it, and what is still open.
It follows the requirements in `WebMasterStudio_Authentication_Brief_EN.pdf` (49 tasks: AUTH, MAIL, BIZ, FED, IDP, OPS, QA).

Last updated: 2026-12-01. Overall progress against the brief: **about 52%**.

---

## 1. What this application is

A sign-in and account system for WebMasterStudio. A visitor can:

- create an account and sign in with **email + password**, after proving they own the mailbox with a 6-digit emailed code;
- choose **Personal email** or **Business (work) email**; business mode ties a person to a company through its verified domain;
- sign in with a **provider** (Google, Microsoft, GitLab and Discord work today; 15 more are shown but not built);
- **recover** a forgotten password with a one-time emailed link;
- manage the account: change email, add a work mailbox, link or unlink providers.

Company administrators can verify a domain, invite people, and approve or remove members.

It has three parts:

| Part | What it is | Where |
|---|---|---|
| **Screens** (what people see) | Next.js pages and components | `src/app`, `src/components` |
| **Server** (the rules and the data) | API routes, security logic, database, email | `src/app/api`, `src/server` |
| **Contract** (the link between them) | Typed request/response definitions and a client | `src/lib/auth-client` |

Technology: Next.js 16 (App Router), React 19, TypeScript, Tailwind v4, SQLite (Node's built-in `node:sqlite`), Argon2id password hashing, `jose` for token checks, `nodemailer` for email.

---

## 2. Running it

```bash
npm install
npm run dev          # http://localhost:3000
```

Rules of thumb:

- Open the app at **`http://localhost:3000`** (not `127.0.0.1`). Provider redirect URLs are registered for `localhost`.
- **Restart the dev server after changing `.env.local` or adding a database migration.** Both are read only at start-up.
- Only one dev server should run. If port 3000 is busy, stop the old one first.
- Other scripts: `npm run build`, `npm start`, `npm run lint`, `npx tsc --noEmit`.

### Settings (`.env.local`, never committed)

Only the **names** are listed here. Never paste values into chat or commit them.

| Name | Purpose |
|---|---|
| `AUTH_SECRET` | Key for the keyed digests of codes and hashed addresses. Required. |
| `AUTH_URL` (or `APP_URL`) | The public address of the app, `http://localhost:3000` in development. |
| `OPS_API_TOKEN` | Secret header value (`x-ops-token`) for the operator-only endpoints. |
| `OAUTH_<PROVIDER>_CLIENT_ID` / `OAUTH_<PROVIDER>_CLIENT_SECRET` | Provider credentials. `<PROVIDER>` = `GOOGLE`, `MICROSOFT`, `GITLAB`, `DISCORD`. A provider is offered only when both are set. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` | Real email delivery. Without `SMTP_HOST`, mail only goes into the development table. |
| `PWNED_CHECK=off` | Skips the compromised-password lookup (used in tests). |
| `TRUST_PROXY=1` | Production only: trust the proxy's `X-Forwarded-For` for rate limits. Set it only behind a proxy you control. |
| `NEXT_PUBLIC_*` | Old browser-only demo values. They go away when the legacy code is deleted. |
| `NEXT_PUBLIC_AUTH_UI_PREVIEW=1` | Shows unfinished screens with sample data. Leave unset for real use. |
| `OAUTH_FAKE`, `OAUTH_FAKE_CLIENT_ID`, `OAUTH_FAKE_CLIENT_SECRET` | Development only: turns on a built-in fake provider for testing. Never in production. |

---

## 3. The screens

| Address | File | What it does |
|---|---|---|
| `/` | `src/app/page.tsx`, `components/LoginForm.tsx` | The sign-in page: Personal/Business switch, email and password, Show password, Remember me, Forgot password, Create account, Email verification, and the provider buttons. The four featured buttons are large; the other providers sit under "More options". |
| (dialog) | `components/EmailVerificationModal.tsx` | The code dialog and the "choose a password" step: masked destination, 6-digit code with paste and autofill, resend countdown, Change email, and clear messages for wrong, expired or replaced codes. |
| (dialog) | `components/ForgotPasswordModal.tsx` | Asks for an email and always answers the same way, so it never reveals whether an account exists. |
| (dialog) | `components/ReauthModal.tsx` | Asks the person to confirm their password again before a sensitive action. |
| `/reset-password` | `app/reset-password/page.tsx` | Where the emailed reset link lands. The token is read once and removed from the address bar. |
| `/dashboard` | `app/dashboard/page.tsx` | The signed-in home. Redirects to sign-in when there is no session. |
| `/account` | `app/account/page.tsx` | Emails and their verification status, connected providers (link/unlink), memberships, add a password, change email. |
| `/org/{orgId}` | `app/org/[orgId]/page.tsx` | Company admin: domains and DNS proof, members, invitations. Non-admins see nothing. |
| `/invite` | `app/invite/page.tsx` | Accepting an invitation link. |
| (shared) | `Modal.tsx`, `ProviderButton.tsx`, `Brand.tsx`, `icons.tsx`, `provider-icons.tsx` | Accessible dialog (focus trap, Esc), provider button, logo/background images, icons. |
| (visual) | `Logo3D.tsx`, `RibbonBackdrop.tsx`, `lib/three/*`, `lib/ribbon.ts` | Earlier 3D logo and ribbon scenes. The page now uses pre-rendered images for speed. |
| (list) | `lib/providers.ts` | The 19 providers shown on the page, which are featured, and which are live. |

Design: dark navy glow card, crystal-ribbon background. The four configured providers (Google, Microsoft, GitLab, Discord) are the large buttons at the top.

---

## 4. How each journey works

### 4.1 Sign up with email and password
1. The person enters an address and picks Personal or Business.
2. `POST /api/auth/email/start` creates an *enrollment* and emails a 6-digit code. The answer is the same whether or not the address already has an account.
3. `POST /api/auth/email/verify` checks the code. On success the server returns a one-time **proof**.
4. `POST /api/auth/signup/complete` takes the proof plus a password. Only now is the account created and a session started.

Nothing is stored for the password until the mailbox is proven, so an abandoned sign-up cannot leave a usable password on someone else's address.

### 4.2 Sign in and out
`POST /api/auth/signin` checks the password. Wrong credentials and unknown addresses give the same neutral answer, and a dummy hash keeps the response time equal. `POST /api/auth/signout` ends the session on the server.

### 4.3 Forgot password
`POST /api/auth/recovery/request` always answers the same way and emails a separate single-use link (30 minutes). `POST /api/auth/recovery/reset` sets the new password, ends every session and sends a notice. The person then signs in normally. A verification code can never reset a password. A provider-only account gets an email explaining how to sign in instead.

### 4.4 Sign in with a provider (Google, Microsoft, GitLab, Discord)
1. The button sends the browser to `/api/auth/oauth/{provider}/start`. The server creates a one-use `state`, PKCE challenge and (for OpenID) nonce, ties them to the browser with a short-lived cookie, and redirects to the provider.
2. The provider returns to `/api/auth/oauth/{provider}/callback`. The server checks the `state` (one use, same browser, same provider, within 10 minutes), exchanges the code on the server, verifies the signed ID token (signature, issuer, audience, expiry, nonce), and reads the profile.
3. Then one of these happens:

| Situation | Result |
|---|---|
| The provider account is already linked | Signed in, a new session is issued. |
| New person | Redirect to `/?verify=1&enrollment=…`. They prove their contact address with an emailed code, then `POST /api/auth/signup/complete-provider` creates the account (no password). |
| The provider's email already belongs to an account | Not signed in. The person is told to sign in the usual way and **link** the provider from the account page. A provider can never take over an account just by claiming an address. |
| Provider shared no email | `?error=no_email` (currently a dead end; see section 12). |
| Business mode with a personal mailbox | `?error=consumer_domain`. |
| Cancelled or failed | `?error=access_denied` or `?error=provider_error`. |

Tokens are used once on the server and are never stored, logged or sent to the browser.

### 4.5 Link, unlink and "confirm it's you"
- **Link:** `POST /api/auth/oauth/{provider}/link` (needs a recent sign-in) returns the provider URL. A provider account already owned by someone else is refused.
- **Unlink:** `POST /api/auth/identities/unlink`. The last way to sign in can never be removed.
- **Confirm with provider:** `POST /api/auth/oauth/{provider}/reauth` lets a person who has no password prove "recent authentication" by signing in again with a linked provider.

### 4.6 Company (business) access
- An **operator** creates a company and names the first administrator (`POST /api/ops/orgs`, protected by `OPS_API_TOKEN`).
- Domain proof is a DNS TXT record: name `_webmasterstudio-verify.<domain>`, value `wms-verify=<code>`. `POST /api/orgs/{id}/domains/{domainId}/check` looks it up.
- The first administrator must use the nominated, verified work mailbox on a verified domain.
- Admins can invite people (single-use links bound to one address and role) and approve or remove members.
- If two companies claim the same domain, the claim goes to **review** and an operator decides.
- **Access is decided on every request**: active membership, active verified work mailbox, and an exact verified domain. Removing a member, changing a work address or suspending a domain cuts access immediately, even in an open session.
- One person can hold memberships in two companies with different roles.

### 4.7 Change email and add a work mailbox
Needs a recent sign-in. The new address is verified by a code, the old address gets a notice, and nothing switches until the code is confirmed. Removing a work address suspends memberships that depend on it. The last way to sign in cannot be removed.

---

## 5. The server (`src/server`)

| File | What it does |
|---|---|
| `config.ts` | Central numbers: code length/lifetime/attempts, rate limits, session lifetimes, token lifetimes. |
| `http.ts` | JSON helper, same-origin and JSON-only check (CSRF defence), client address handling. |
| `db/index.ts` | Opens the SQLite database, runs migrations, and offers `one`, `all`, `run` and `tx` (transactions). |
| `db/migrations.ts` | The database structure, in numbered steps (001 to 005). |
| `auth/email-address.ts` | One comparison rule for addresses: the domain is lowercased (internationalized names become ASCII), the part before `@` is kept exactly. |
| `auth/password.ts` | Argon2id hashing, 15 to 256 characters, compromised-password check, equal-time dummy hash. |
| `auth/codes.ts` | Issues and checks one-time codes bound to purpose, address and enrollment. Only a keyed digest is stored. |
| `auth/service.ts` | The email, sign-up, sign-in and recovery journeys (section 4.1 to 4.3). |
| `auth/session.ts` | Server-side sessions, cookie, CSRF token, "recent authentication". |
| `auth/security.ts` | Hashing helpers, rolling rate limits, redacted audit log. |
| `auth/domains.ts` | Tells consumer mailboxes (gmail.com…) from company domains. |
| `auth/company.ts`, `auth/orgs.ts` | Company logic: domains, DNS proof, members, invitations, review and transfer. |
| `auth/account-email.ts` | Change address, add and remove work mailbox. |
| `auth/route.ts` | Wrappers that give every route the same checks: `publicPost`, `sessionPost`, `orgRoute`, `opsRoute`. |
| `mail/outbox.ts` | The email queue: unique key per message so retries never duplicate, up to 5 attempts, real SMTP or the development table. |
| `mail/templates.ts` | English templates: code, account-exists notice, reset link, password changed, invitation, address-change notice. |
| `oauth/engine.ts` | The provider flow (section 4.4 to 4.5): start, callback, token checks, sign-in, link, reauth. |
| `oauth/signup.ts` | Finishes a provider sign-up after the address is proven. |
| `oauth/config.ts` | Finds a provider and its credentials; a provider is on only when both are set. |
| `oauth/types.ts` | The contract each provider file must follow. |
| `oauth/providers/*.ts` | One small file per provider: its addresses, permissions and how to read its profile. |
| `oauth/fake.ts` | Development-only fake provider for testing the engine. Off unless `OAUTH_FAKE=1`; never in production. |

### Security built in

- Passwords: Argon2id, at least 15 characters, no character-type rules, paste allowed, compromised passwords refused, no plaintext in storage or logs.
- Sessions: random token in an HttpOnly cookie (`Secure` in production), only its hash is stored; new token at every sign-in; idle and absolute limits (30 min / 12 h, or 7 d / 30 d with Remember me); sign-out revokes on the server.
- Every state-changing request needs a JSON body, a same-origin check and (when signed in) the `x-csrf-token` header.
- Sensitive actions need a recent sign-in (within 10 minutes).
- Codes: 6 digits, 10 minutes, 5 attempts, 60-second resend, rolling limits per address and per source, single use, newest code replaces older ones.
- Public email answers never reveal whether an account exists.
- The audit log records events with passwords, codes, links, sessions and tokens redacted.
- Provider tokens are never stored or logged; an email from a provider is only a suggestion until the person proves it.

---

## 6. API reference

Public = no sign-in needed. Session = signed in plus CSRF header. Fresh = also a recent sign-in.

| Endpoint | Type | Purpose |
|---|---|---|
| `GET /api/auth/session` | Public | Who is signed in, plus the CSRF token. |
| `POST /api/auth/email/start`, `verify`, `resend`, `change` | Public | The email verification journey. |
| `POST /api/auth/signup/complete` | Public | Create the account with a password (needs proof). |
| `POST /api/auth/signup/complete-provider` | Public | Create the account after a provider sign-up (needs proof). |
| `POST /api/auth/signin`, `signout` | Public / Session | Sign in and out. |
| `POST /api/auth/recovery/request`, `reset` | Public | Forgot-password journey. |
| `POST /api/auth/reauth` | Session | Confirm with password. |
| `POST /api/auth/password/set` | Session, Fresh | Add a password to a provider-only account. |
| `GET /api/auth/providers` | Public | Providers that are switched on. |
| `GET /api/auth/oauth/{p}/start`, `/callback` | Browser redirects | Provider sign-in. |
| `POST /api/auth/oauth/{p}/link`, `/reauth` | Session (link also Fresh) | Link a provider, confirm with a provider. |
| `POST /api/auth/identities/unlink` | Session, Fresh | Remove a linked provider. |
| `POST /api/account/email/change/start`, `confirm` | Session, Fresh | Change email address. |
| `POST /api/account/email/add/start`, `confirm`; `/remove` | Session, Fresh | Add or remove a work mailbox. |
| `GET/POST /api/orgs/{id}/domains`; `POST …/domains/{d}/check` | Admin | Company domains and DNS check. |
| `GET /api/orgs/{id}/members`; `POST …/members/{userId}` | Admin | List, approve, change role, remove. |
| `GET/POST /api/orgs/{id}/invitations`; `POST …/{inv}/revoke` | Admin | Invitations. |
| `POST /api/invitations/accept` | Session | Accept an invitation. |
| `POST/GET /api/ops/orgs`; `POST /api/ops/orgs/{id}/domains/{d}` | Operator header | Onboard a company, resolve a domain review. |
| `GET /api/dev/outbox` | Development only | Read the codes and links the app "emailed". |
| `POST /api/dev/dns` | Development only | Publish a fake DNS record for testing domain proof. |
| `/api/dev/fake-idp/*` | Development only, `OAUTH_FAKE=1` | The fake provider. |

The exact request and response shapes, and every error code, are in `src/lib/auth-client/contract.ts`. The screens call only the functions in `src/lib/auth-client/index.ts` (for example `emailStart`, `signIn`, `providerStartUrl`). Those functions never throw, add the CSRF header for you, and return `{ ok: false, code: "unavailable" }` if the network fails.

---

## 7. The database

File: `data/webmasterstudio.db` (ignored by git). SQLite is right for development and demos. A production launch should move to PostgreSQL.

| Table | Holds |
|---|---|
| `users` | One row per person. The ID never changes. Password hash is empty for provider-only accounts. |
| `user_emails` | Every address a person owns: as typed, comparison key, personal or work, verified time. |
| `identities` | Linked provider accounts, keyed by provider, issuer and subject. Unique, so two people can never own the same one. |
| `organizations`, `organization_domains`, `domain_challenges` | Companies, their domains, and the DNS proofs. |
| `memberships` | Who belongs to which company, role and status. |
| `invitations` | Single-use invitation tokens (stored as hashes). |
| `enrollments` | Sign-ups in progress (email not yet proven). |
| `email_challenges` | One-time codes (stored as keyed digests). |
| `password_resets` | Reset links (stored as hashes). |
| `email_changes` | Address changes and work-mailbox additions in progress. |
| `sessions` | Server-side sessions (stored as hashes). |
| `oauth_transactions` | One-use provider login state: PKCE, nonce, browser binding. |
| `pending_identities` | A provider identity waiting for its address to be proven. |
| `rate_events` | Rolling counters for rate limits. |
| `email_outbox` | The email queue with status, attempts, delivery and bounce times. |
| `audit_events` | Redacted event log. |
| `provider_registry` | Planned per-provider records (owner, scopes, flags, expiry). Not yet in use. |

---

## 8. The 19 providers

| Provider | Status |
|---|---|
| **Google, Microsoft, GitLab, Discord** | **Built.** Sign-in, sign-up, link, unlink, confirm-with-provider. Discord proven end to end; Google and GitLab proven up to the code step; Microsoft not yet tried. |
| Apple, X, Facebook, Slack, GitHub, LinkedIn, and the rest | Shown on the page under "More options" as "Not available yet". Not built. |

Redirect URLs to register for each built provider (development):

```
http://localhost:3000/api/auth/oauth/google/callback
http://localhost:3000/api/auth/oauth/microsoft/callback
http://localhost:3000/api/auth/oauth/gitlab/callback
http://localhost:3000/api/auth/oauth/discord/callback
```

Step-by-step setup for each provider console is in `PROVIDER_SETUP_GUIDE.md`. Provider notes:

- **Microsoft** must be a multi-tenant + personal-accounts app. Its email is always treated as unverified, so a Microsoft sign-up always verifies the address by code.
- **GitLab** needs a *Confidential* app with scopes `openid`, `email`, `profile`.
- **Google** in "Testing" mode only admits the test users listed on the consent screen.
- **Adding a provider** means writing one small file in `src/server/oauth/providers/` that follows `oauth/types.ts`, registering it in `providers/index.ts`, adding its credentials, and adding its entry in `lib/providers.ts`.

---

## 9. Email

- Every message is queued in `email_outbox` with a unique key, so a retry never sends it twice. Failed sends are retried up to 5 times.
- With `SMTP_HOST` set, mail goes out through that server. Without it (development), mail is stored and can be read at `GET /api/dev/outbox`.
- Templates (English): verification code, "you already have an account", password reset link, password changed, invitation, address-change notice.
- Currently a **temporary Gmail account** sends the mail, with the sender name "webmaster". This is for demos only.
- For production the brief asks for a sender on a domain Deftronic controls with SPF, DKIM and DMARC aligned, a bounce/delivery webhook, and registration with Apple's private relay. Not done yet.

---

## 10. Developer tools

- **Dev mailbox:** `GET /api/dev/outbox` shows the newest messages, including codes and reset links.
- **Fake DNS:** `POST /api/dev/dns` with `{ name, value }` lets domain proof succeed without real DNS.
- **Fake provider:** start the dev server with `OAUTH_FAKE=1` plus the two fake credentials to exercise the provider flow without a real login.
- **Operator calls:** send the header `x-ops-token` with the value of `OPS_API_TOKEN`.
- **Test scripts:** the QA agent's matrix lives in `qa/matrix-*.test.mjs` (`npm run test:qa`). Reference scripts for the journeys: `qa/phase-a.e2e.mjs` (email and sign-in), `qa/phase-b.e2e.mjs` (company access), `qa/phase-c.oauth.e2e.mjs` (provider engine). Run these against a running dev server.

---

## 11. Files and documents

| File | What it is |
|---|---|
| `HANDBOOK.md` | This guide. |
| `README.md` | Standard project readme. |
| `HANDOFF_AUTH.md` | The working agreement between the server work and the screen work: who owns which files, endpoint status, and requests between agents. |
| `PROVIDER_SETUP_GUIDE.md` | Provider-by-provider console steps and redirect URLs. |
| `AUTH_FRONTEND_SETUP.md` | Earlier frontend setup notes. |
| `ANTIGRAVITY_PROMPT_OAUTH.md` | The instructions given to the UI agent for the provider work. |
| `docs/QA_RESULTS.md`, `ACCEPTANCE_EVIDENCE.md`, `IMPLEMENTATION_PACKAGE.md`, `PROVIDER_RELEASE_REGISTER.md`, `RUNBOOK.md`, `SECURITY_REVIEW.md` | The QA agent's results, evidence, release records, operations notes and security findings. |
| `public/images` | Background and logo images. |
| `_mockups` | Design reference images. |
| `src/lib/client-auth/**`, `src/app/auth/**` | **Old browser-only demo sign-in.** To be deleted once the dashboard stops importing it. |

Ownership: server code (`src/server`, `src/app/api`, `src/lib/auth-client`, migrations, `.env*`) is one stream; screens (`src/components`, pages, `public`) are another; `qa/` and `docs/` belong to QA. Cross-requests go in `HANDOFF_AUTH.md`.

---

## 12. Status against the brief and what is still open

| Section | Progress | Open items |
|---|---|---|
| **AUTH** (6) | ~86% | AUTH-02: Apple and X are not featured as the brief says (a deliberate choice for now); 15 provider buttons are not live. |
| **MAIL** (6) | ~83% | MAIL-04: bounce webhook, DKIM/DMARC on a Deftronic domain, Apple relay, production sender. |
| **BIZ** (6) | ~86% | Real DNS lookups untested (a fake record is used); org and invite screens still partly use sample data. |
| **FED** (5) | ~72% | Provider registry with owners and flags; unlink notice email; phone and back-button testing. |
| **IDP** (19) | ~18% | 4 of 19 built. Remaining 15 not started. |
| **OPS** (4) | ~50% | Admin passkeys (OPS-02), monitoring and alerts (OPS-03), account deletion and revocation callbacks (OPS-04). |
| **QA** (3) | ~33% | Paused. 7 matrix cases skipped; per-provider proofs; device testing. |

Known gaps worth knowing:

- **No-email providers:** if a provider shares no email (a private GitLab address, a Discord account with no email), the person currently gets `no_email` and cannot continue. The brief wants them to type an address and verify it.
- **Production needs:** a production database (PostgreSQL), a real sender domain, a deployed HTTPS address, provider production credentials and reviews, and a secret manager instead of `.env.local`.
- **Secrets that appeared in chat** (a Google client secret earlier, and temporary mail credentials) should be rotated.

---

## 13. Troubleshooting

| Symptom | Cause and fix |
|---|---|
| `redirect_uri_mismatch` (Google), "redirect URI … is not valid" (GitLab), "Invalid OAuth2 redirect_uri" (Discord) | The callback URL in section 8 is not saved on that provider's app. Add it exactly (`http`, `localhost`, no trailing slash) and save. |
| Google "Access blocked" for your account | The consent screen is in Testing mode: add the account as a test user. |
| A provider button shows "Not available yet" | That provider is not built, or its `OAUTH_*` credentials are missing. |
| No code email arrives | Check spam. Check the newest entry at `/api/dev/outbox` to see whether it was sent through SMTP or only stored. Make sure `SMTP_*` are set and the server was restarted. |
| `no such column` or a missing table | A migration was added but the server was not restarted. Restart it. |
| Styles look stale in development | Delete the `.next` folder and restart. |
| "Too many attempts" while testing | Rolling rate limits are working as designed. Wait, or use a different test address. |
| Microsoft login fails with an issuer or tenant error | The Entra app must support "any organizational directory and personal Microsoft accounts". |

---

## 14. Glossary

- **Enrollment:** a sign-up in progress before the mailbox is proven.
- **Proof:** a one-time value issued after a correct code. It allows the next step (choosing a password, or finishing a provider sign-up).
- **Identity:** a provider account linked to a person (for example one Google account).
- **Issuer / subject:** the provider's name for itself and its permanent ID for the person. Together they identify a provider account.
- **PKCE, state, nonce:** one-time values that tie a provider login to the browser that started it and to the token that comes back.
- **Fresh (recent) authentication:** the person proved who they are within the last 10 minutes.
- **Membership:** a person's link to a company, with a role and a status.
- **Operator:** the person at WebMasterStudio who onboards companies, using `OPS_API_TOKEN`.
