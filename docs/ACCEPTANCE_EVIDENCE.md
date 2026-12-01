# Acceptance Evidence Register

Environment: `http://localhost:3000` (Next.js dev server, SQLite `data/webmasterstudio.db`, `PWNED_CHECK=off`)  
Last updated: 2026-12-01

> Status definitions:
> - **Done and tested**: Implemented and proven by passing automated tests in `qa/`.
> - **Partial**: Partially implemented or only testable for LIVE subset; PLANNED endpoints or external integrations remain.
> - **Not started**: Endpoint/feature is PLANNED or not yet implemented.

| Ticket | Summary | Status | Implementation File(s) | Test / Evidence | Environment |
|---|---|---|---|---|---|
| AUTH-01 | Personal & Business email modes + Email verification action | Partial | `src/components/LoginForm.tsx`, `src/server/auth/service.ts` | Backend API tested (`qa/matrix-01-*.test.mjs`, `qa/matrix-04-*.test.mjs`); UI not tested by QA | local |
| AUTH-02 | Featured & More options provider layout + responsive | Partial | `src/components/LoginForm.tsx`, `src/lib/providers.ts`, `src/app/api/auth/providers/route.ts` | `GET /api/auth/providers` LIVE; UI/browser not tested | local |
| AUTH-03 | Immutable user ID, related emails, identities, memberships | Partial | `src/server/db/migrations.ts`, `src/server/auth/service.ts` | User & email records tested (`qa/matrix-01-*.test.mjs`, `qa/matrix-06-*.test.mjs`); OAuth & orgs PLANNED | local |
| AUTH-04 | Email comparison policy (exact local part, lowercase ASCII domain) | Done and tested | `src/server/auth/email-address.ts`, `src/server/db/migrations.ts` | `qa/matrix-01-personal-signup-signin.test.mjs`, `qa/matrix-11-concurrency-and-replay.test.mjs` | local |
| AUTH-05 | Password enrollment bound to verified mailbox + neutral sign-in | Done and tested | `src/server/auth/service.ts`, `src/app/api/auth/signup/complete/route.ts`, `src/app/api/auth/signin/route.ts` | `qa/matrix-01-personal-signup-signin.test.mjs`, `qa/matrix-00-protections.test.mjs` | local |
| AUTH-06 | Argon2id, >=15 char passphrase, common/breach screening | Done and tested | `src/server/auth/password.ts` | `qa/matrix-00-protections.test.mjs`, `qa/matrix-01-personal-signup-signin.test.mjs` (`PWNED_CHECK=off` in local QA) | local |
| MAIL-01 | CSPRNG 6-digit codes, HMAC digest, 5 attempts, 60s resend, rolling limits | Done and tested | `src/server/auth/codes.ts`, `src/server/auth/security.ts`, `src/server/config.ts` | `qa/matrix-02-code-errors-resend-race.test.mjs`, `qa/matrix-03-purpose-and-address-binding.test.mjs` | local |
| MAIL-02 | Verify personal inbox (consumer & custom domains) | Done and tested | `src/server/auth/service.ts`, `src/app/api/auth/email/start/route.ts`, `verify/route.ts` | `qa/matrix-01-personal-signup-signin.test.mjs` | local |
| MAIL-03 | Code dialog, resend, change email invalidating old challenge | Done and tested | `src/server/auth/service.ts`, `src/app/api/auth/email/change/route.ts`, `resend/route.ts` | `qa/matrix-02-code-errors-resend-race.test.mjs` | local |
| MAIL-04 | Transactional email queue, dedupe, English templates, SMTP/relay | Partial | `src/server/mail/outbox.ts`, `src/server/mail/templates.ts` | Dev outbox & templates tested (`qa/matrix-01..12`); live SMTP/SPF/DKIM/DMARC & Apple relay not tested | local |
| MAIL-05 | Neutral password recovery, single-use reset link, session revocation | Partial | `src/server/auth/service.ts`, `src/app/api/auth/recovery/request/route.ts`, `reset/route.ts` | Known/unknown tested (`qa/matrix-12-password-recovery.test.mjs`); provider-only skipped (OAuth PLANNED) | local |
| MAIL-06 | Safe verified address change with reauth & work-membership suspension | Not started | `src/lib/auth-client/contract.ts` (contract only) | Skipped in `qa/matrix-10-offboarding-and-email-change.test.mjs` (`/api/account/email/change/*` PLANNED) | local |
| BIZ-01 | Company onboarding & designated first administrator | Not started | `src/server/db/migrations.ts` (schema only) | `/api/orgs/**` PLANNED | — |
| BIZ-02 | DNS TXT challenge & verification | Not started | `src/server/db/migrations.ts` (schema only) | `/api/orgs/**` PLANNED | — |
| BIZ-03 | Exact verified domain matching; reject public suffixes & consumer domains | Partial | `src/server/auth/domains.ts`, `src/server/auth/company.ts` | Consumer/relay & unregistered domain tested (`qa/matrix-04-*.test.mjs`, `qa/matrix-06-*.test.mjs`); `no_match` skipped (`qa/matrix-08-*.test.mjs`) | local |
| BIZ-04 | Individual work mailbox verification | Partial | `src/server/auth/service.ts`, `src/server/auth/company.ts` | Work signup tested (`qa/matrix-06-*.test.mjs`); provider+work flow PLANNED | local |
| BIZ-05 | Invitation acceptance, admin approval, role enforcement | Not started | `src/server/auth/company.ts` (partial helper) | Skipped in `qa/matrix-05-*.test.mjs`, `qa/matrix-07-*.test.mjs` | — |
| BIZ-06 | Offboarding, domain suspension/transfer, multi-org isolation | Not started | `src/server/auth/session.ts` (`revokeUserSessions` helper) | Skipped in `qa/matrix-10-offboarding-and-email-change.test.mjs` | — |
| FED-01 | Provider registry, feature flags, owners, separate test/prod apps | Partial | `src/server/db/migrations.ts` (`provider_registry`), `src/app/api/auth/providers/route.ts` | `GET /api/auth/providers` LIVE; `provider_registry` wiring PLANNED | local |
| FED-02..05 | Secure OAuth callbacks, identity resolution, linking/unlinking, interrupted sign-in | Not started | `src/server/db/migrations.ts` (`oauth_transactions`, `identities`) | `/api/auth/oauth/*` PLANNED; skipped in `qa/matrix-09`, `11` | — |
| IDP-01..19 | Individual provider integrations (Google .. LINE) | Not started | `PROVIDER_SETUP_GUIDE.md` (setup docs) | OAuth routes PLANNED | — |
| OPS-01 | Server sessions, Secure/HttpOnly/SameSite=Lax, CSRF, rotation, idle/abs expiry | Done and tested | `src/server/auth/session.ts`, `src/server/auth/route.ts`, `src/server/http.ts` | `qa/matrix-00-protections.test.mjs`, `qa/matrix-01-personal-signup-signin.test.mjs` | local |
| OPS-02 | Fresh auth for sensitive actions, admin MFA | Partial | `src/server/auth/route.ts` (`fresh`), `src/app/api/auth/reauth/route.ts`, `password/set/route.ts` | `reauth` & `password/set` LIVE; domain/role/linking endpoints PLANNED; passkey MFA not implemented | local |
| OPS-03 | Redacted audit_events & delivery/sign-in monitoring | Partial | `src/server/auth/security.ts` (`audit`), `src/server/mail/outbox.ts` | Redaction & schema implemented; alerting/metrics external | local |
| OPS-04 | Provider revocation callbacks, account deletion, retention, disable switches | Not started | `src/server/db/migrations.ts` (`provider_registry`) | Deletion/revocation endpoints PLANNED | — |
| QA-01 | 12-case email & company acceptance matrix | Partial | `qa/matrix-00..12*.test.mjs`, `qa/lib/http.mjs` | 14/21 tests pass (0 fail), 7 skipped (awaiting PLANNED endpoints); see `docs/QA_RESULTS.md` | local |
| QA-02 | Prove every enabled provider end to end (19 providers) | Not started | — | Awaits OAuth routes (`FED-02`, `IDP-01..19`) | — |
| QA-03 | Cross-browser & accessibility release (desktop, iPhone, Samsung) | Not started | — | Manual/device QA pending UI & OAuth completion | — |
