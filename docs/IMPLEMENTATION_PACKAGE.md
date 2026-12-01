# Implementation Package Handover

Branch: `feature/auth-backend`  
Brief reference: `WebMasterStudio_Authentication_Brief_EN.pdf` (QA & vendor handover, p. 15)

## 1. How to Run, Build, and Migrate

### Prerequisites
- Node.js 22+ (uses built-in `node:sqlite`, `node:test`, `node:crypto`, and `node:url`)
- `npm install`

### Development
```powershell
npm run dev
```
Starts Next.js on `http://localhost:3000`. In non-production (`NODE_ENV !== "production"`), emails are stored in `email_outbox` with `transport = 'dev-outbox'` and readable at `GET /api/dev/outbox`.

### Production Build & Start
```powershell
npm run build
npm run start
```

### Database Migrations
- Migrations run **automatically** on first database access in `src/server/db/index.ts` (`open()` -> `migrate(database)`).
- Applied migration IDs are recorded in `schema_migrations (id, applied_at)`.
- Current migration: `001_init` in `src/server/db/migrations.ts`.

### QA Test Suite
```powershell
$env:PWNED_CHECK="off"
npm run test:qa
```
Runs `node --test "qa/**/*.test.mjs"`.

---

## 2. Folder Map

| Path | Purpose |
|---|---|
| `src/server/config.ts` | Central limits, session TTLs, password rules, `AUTH_SECRET`, `APP_URL` |
| `src/server/http.ts` | JSON response helper (`no-store`, `Referrer-Policy: no-referrer`), `clientIp`, `assertSameOrigin`, `readJson` |
| `src/server/db/index.ts` | `node:sqlite` connection (`WAL`, `foreign_keys = ON`, `busy_timeout = 5000`), `one`, `all`, `run`, `tx` |
| `src/server/db/migrations.ts` | ANSI-compatible SQL schema (`001_init`: users, emails, identities, orgs, domains, invitations, memberships, enrollments, challenges, resets, sessions, rate_events, email_outbox, audit_events, provider_registry, oauth_transactions) |
| `src/server/auth/codes.ts` | 6-digit CSPRNG one-time codes, HMAC digests, attempt limits, resend delay, single-use consumption |
| `src/server/auth/company.ts` | Exact domain matching, invitation lookup, `companyStateFor`, `activateWorkMembership` |
| `src/server/auth/domains.ts` | `tldts`-based domain classification (`company_candidate`, `consumer`, `public_suffix`, `invalid`) |
| `src/server/auth/email-address.ts` | `parseEmail` (case-preserving local part, lowercase ASCII/punycode domain), `maskEmail` |
| `src/server/auth/password.ts` | Argon2id hashing/verification, >=15-char length check, common list, Pwned Passwords range API |
| `src/server/auth/route.ts` | `publicPost` and `sessionPost` wrappers (origin/JSON/CSRF/fresh-auth checks, HTTP status mapping) |
| `src/server/auth/security.ts` | `sha256`, `hmac`, `randomToken`, `safeEqualHex`, `ipHash`, rolling `rateLimit`, redacted `audit` |
| `src/server/auth/service.ts` | Signup, sign-in, password recovery/reset, `loadSessionUser` |
| `src/server/auth/session.ts` | Server-controlled sessions (`wms_session` / `__Host-wms_session`), idle/absolute expiry, rotation, revocation, CSRF check |
| `src/server/mail/outbox.ts` | Transactional queue (`email_outbox`) with `dedupe_key`, SMTP / dev-outbox transport, delivery/bounce recording |
| `src/server/mail/templates.ts` | English HTML/text email templates (`verify_code`, `account_exists`, `password_reset`, `provider_only_recovery`, `password_changed`, `invitation`, `address_change_notice`) |
| `src/app/api/auth/**` | Next.js App Router API endpoints (see `HANDOFF_AUTH.md` for LIVE vs PLANNED status) |
| `src/app/api/dev/outbox/route.ts` | Dev-only outbox reader (returns 404 in production) |
| `src/lib/auth-client/contract.ts` | Shared TypeScript request/response/error contract |
| `src/lib/auth-client/index.ts` | Typed client SDK used by UI |
| `qa/` | Automated QA acceptance matrix (`qa/matrix-*.test.mjs`), HTTP helper (`qa/lib/http.mjs`), `qa/phase-a.e2e.mjs`, `qa/results/matrix.json` |

---

## 3. Environment Variables

### Core Server & Mail Variables (from `src/server/**`)

| Variable | Secret? | Default / Example | Purpose |
|---|---|---|---|
| `AUTH_SECRET` | **Yes** | (required, >=16 chars) | HMAC-SHA256 key for one-time code digests and IP hashes (`src/server/config.ts`) |
| `APP_URL` | No | `http://localhost:3000` | Canonical base URL for origin checks, reset links, and OAuth callbacks |
| `AUTH_URL` | No | fallback for `APP_URL` | Secondary base URL fallback |
| `NODE_ENV` | No | `development` | `production` enables `__Host-wms_session` Secure cookie and disables dev outbox |
| `DATABASE_PATH` | No | `data/webmasterstudio.db` | SQLite database file path |
| `PWNED_CHECK` | No | unset (enabled) | Set to `off` to skip Pwned Passwords k-anonymity lookup (e.g. in offline QA) |
| `SMTP_HOST` | No | unset (dev outbox) | SMTP server hostname; when unset in dev, mail stays in `email_outbox` |
| `SMTP_PORT` | No | `587` | SMTP port |
| `SMTP_SECURE` | No | unset | Set to `1` for TLS (`secure: true`) |
| `SMTP_USER` | No | unset | SMTP username |
| `SMTP_PASS` | **Yes** | unset | SMTP password |
| `MAIL_FROM` | No | `WebMasterStudio <no-reply@localhost>` | Sender address (must align with SPF/DKIM/DMARC in production) |

### Provider Variables (from `src/app/api/auth/providers/route.ts` & `PROVIDER_SETUP_GUIDE.md` §0.4)

Current temporary feature-flag env vars in `GET /api/auth/providers` (until `provider_registry` is wired):
- `NEXT_PUBLIC_GOOGLE_CLIENT_ID`, `NEXT_PUBLIC_MICROSOFT_CLIENT_ID`, `NEXT_PUBLIC_GITLAB_CLIENT_ID`, `NEXT_PUBLIC_DISCORD_CLIENT_ID` (non-secret client IDs)

Server-side OAuth variables (for Phase 3 `oauth/*` routes):
- `OAUTH_<NAME>_CLIENT_ID` (non-secret) and `OAUTH_<NAME>_CLIENT_SECRET` (**Secret**) for all 19 providers: `GOOGLE`, `MICROSOFT`, `APPLE`, `X`, `LINKEDIN`, `GITHUB`, `DISCORD`, `FACEBOOK`, `SLACK`, `ZOOM`, `FIGMA`, `NOTION`, `GITLAB`, `BITBUCKET`, `SPOTIFY`, `TWITCH`, `KAKAO`, `AMAZON`, `LINE`.
- Provider-specific extras:
  - `OAUTH_MICROSOFT_TENANT` (No, e.g. `common`)
  - `OAUTH_APPLE_TEAM_ID` (No), `OAUTH_APPLE_KEY_ID` (No), `OAUTH_APPLE_PRIVATE_KEY` (**Yes**, `.p8` key)
  - `OAUTH_GITLAB_ISSUER` (No, optional for self-managed GitLab)

### Credential Handover Policy
- **Never commit** `.env.local` or any secret value to git, docs, or chat.
- Store production secrets in the target environment's secret manager (separate test and production apps per FED-01).
- Deliver credential values only through the agreed encrypted/out-of-band channel.

---

## 4. Database Notes

- **Current engine:** SQLite via Node.js built-in `node:sqlite` (`DatabaseSync`), stored at `DATABASE_PATH` (`data/webmasterstudio.db`) with `WAL` mode, `foreign_keys = ON`, and `busy_timeout = 5000`.
- **Concurrency model:** `tx()` uses `BEGIN IMMEDIATE` to serialize writes without async `await` inside transactions.
- **Postgres migration plan:** `src/server/db/migrations.ts` uses plain ANSI-style SQL (`TEXT` UUIDs, `INTEGER` epoch-ms timestamps, partial unique indexes `WHERE ...`). To port to Postgres, replace `node:sqlite` wrapper in `src/server/db/index.ts` with a Postgres driver (`pg`), convert `?` placeholders to `$1, $2, ...`, and keep transaction boundaries around synchronous/atomic DB operations.
