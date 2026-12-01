# QA Acceptance Matrix Results (QA-01)

Date: 2026-12-01  
Environment: `http://localhost:3000` (Next.js dev server, SQLite `data/webmasterstudio.db`, `PWNED_CHECK=off`)  
Command: `npm run test:qa` (`node --test "qa/**/*.test.mjs"`)  
Totals: **14 passed, 0 failed, 7 skipped (PLANNED endpoints)**

| Case | Initial State | Observed Label (API) | Server Permission Enforced | Result | Date | Environment |
|---|---|---|---|---|---|---|
| 01 | Unauthenticated, fresh personal email | `verifiedAs="email"` | Authenticated personal session, `hasPassword=true`, `memberships=[]`, domain case-insensitive sign-in, local-part case-sensitive | **PASS** | 2026-12-01 | local |
| 02 | Pending personal enrollment with code | `incorrect` (`attemptsLeft=4`), `too_soon`, `locked` (429), `expired` (410) | 1 of 2 parallel submissions wins; 5 wrong attempts lock; `email/change` invalidates old code | **PASS** | 2026-12-01 | local |
| 03 | Pending personal, work, and other enrollments | `incorrect` on cross-enrollments; `invalid_token` on reset; `verifiedAs="email"` on original | Target operations remain pending; original code stays bound to its enrollment & purpose | **PASS** | 2026-12-01 | local |
| 04 | Business mode with `gmail.com`, `outlook.com`, `icloud.com`, `privaterelay.appleid.com` | `422 consumer_domain` (offers Personal or separate work email) | No enrollment created, no email sent, session stays unauthenticated | **PASS** | 2026-12-01 | local |
| 05 | Verified domain, no approved membership | _Expected:_ `work_email` + `awaiting_approval` | _Expected:_ `pending` membership, company data 403 | **SKIPPED** (`needs /api/orgs/**`) | 2026-12-01 | local |
| 06 | Work email on unregistered `acme-corp.example` | `verifiedAs="work_email"`, `company.state="domain_not_registered"` | Authenticated work session (`purpose="work"`, `verifiedAt>0`, `memberships=[]`, no company access) | **PASS** | 2026-12-01 | local |
| 07 | Verified exact domain + valid invitation | _Expected:_ `company.state="active"` + role | _Expected:_ active in invited org only; invitation single-use | **SKIPPED** (`needs /api/orgs/**`, `/api/invitations/accept`) | 2026-12-01 | local |
| 08 | Parent domain verified; unapproved subdomain | _Expected:_ `company.state="no_match"` | _Expected:_ no access to parent company | **SKIPPED** (`needs /api/orgs/**`) | 2026-12-01 | local |
| 09 | Existing user + new OAuth provider with same email | _Expected:_ `error=link_required` | _Expected:_ no auto-merge; explicit auth + fresh session to link | **SKIPPED** (`needs /api/auth/oauth/*`) | 2026-12-01 | local |
| 10 | Active memberships in Company A & B; offboarded from A | _Expected:_ A removed/suspended, B active | _Expected:_ A returns 403 on next request; B remains active | **SKIPPED** (`needs /api/account/email/change/*`, `/api/orgs/**`) | 2026-12-01 | local |
| 11 | Concurrent `signup/complete` (LIVE); OAuth callback replay (PLANNED) | 1 of 2 concurrent tabs succeeds; loser gets `ok=false` | At most 1 user created; OAuth replay subtest skipped | **PASS** (email) / **SKIPPED** (OAuth) | 2026-12-01 | local |
| 12 | Known password user + unknown email (LIVE); provider-only (PLANNED) | `{ok:true}` identical for known/unknown; `weak_password` keeps token | Unknown gets no mail; reset is single-use, no auto-signin, revokes old sessions | **PASS** (known/unknown) / **SKIPPED** (provider-only) | 2026-12-01 | local |

Additional protections (`qa/matrix-00-protections.test.mjs`): **PASS** (non-JSON `415`, foreign `Origin` `403`, CSRF `403`/`200` on `signout`, identical `invalid_credentials` for wrong password vs unknown account, `429 rate_limited`, `HttpOnly` + `SameSite=Lax` cookie flags, no password/hash/code in `/api/auth/session`).
