# Operations & Security Runbook (OPS-03 / OPS-04)

## 1. Monitoring Signals

### Database Tables to Watch
1. **`email_outbox`** (`src/server/db/migrations.ts`, `src/server/mail/outbox.ts`):
   - **Failed deliveries:** `SELECT id, kind, to_address, attempts, last_error, created_at FROM email_outbox WHERE status = 'failed' ORDER BY created_at DESC;`
   - **Bounced emails:** `SELECT id, kind, to_address, bounced_at FROM email_outbox WHERE status = 'bounced' ORDER BY bounced_at DESC;`
   - **Stuck queue:** Rows in `status = 'queued'` with `attempts > 0` or `created_at` older than 5 minutes.
   - **Delivery latency:** Compare `sent_at - created_at` and `delivered_at - sent_at`.

2. **`audit_events`** (`src/server/auth/security.ts`):
   - All events are redacted via `SENSITIVE` key filter (`/pass|code|token|secret|cookie|session|csrf|link|digest|hash|authorization/i`) and store `ip_hash` (HMAC-SHA256 truncated to 24 hex chars), never raw IPs or secrets.
   - **Recorded event `type` values (current):**
     - `email_challenge_issued` (`meta: { purpose, mode }`)
     - `email_verify_failed` (`meta: { reason }`)
     - `email_verified` (`meta: { mode }`)
     - `email_challenge_resent`
     - `signup_completed` (`meta: { mode }`)
     - `signin_failed` (`meta: { reason: "unknown" | "no_password" | "wrong_password" }`)
     - `signin_ok` (`meta: { method: "password" }`)
     - `signout`
     - `recovery_requested`
     - `password_reset_done`
     - `reauth_ok`
     - `password_added`
   - **Alert thresholds to configure:**
     - Spike in `signin_failed` or `email_verify_failed` (credential stuffing / brute-force).
     - Spike in `email_outbox.status IN ('failed', 'bounced')` (SMTP outage, DNS/SPF/DKIM/DMARC misalignment, or Apple relay rejection).
     - OAuth callback error spikes (once `oauth_transactions` / callback routes go live).

---

## 2. Turning a Provider Off (Kill Switch)

- **Phase 3 (`provider_registry`):** Set `enabled = 0` for the failing provider:
  ```sql
  UPDATE provider_registry SET enabled = 0, updated_at = <epoch_ms> WHERE provider = '<provider_id>';
  ```
- **Current temporary implementation (`src/app/api/auth/providers/route.ts`):** Unset `NEXT_PUBLIC_<PROVIDER>_CLIENT_ID` (and `OAUTH_<PROVIDER>_CLIENT_ID`/`_SECRET`) in the environment and restart the app.
- Disabling a provider hides its button on the sign-in screen while preserving email/password sign-in and all other enabled providers (OPS-04).

---

## 3. Rollback Procedure

1. **Provider rollback:** Disable the provider's flag in `provider_registry` (or env) — zero downtime, no schema rollback needed.
2. **Application rollback:** Redeploy the previous release artifact. Database migrations in `src/server/db/migrations.ts` are additive (`001_init`) and tracked in `schema_migrations`.
3. **Emergency rate-limit / outbox recovery:** Prune stale `rate_events` (`DELETE FROM rate_events WHERE ts < <cutoff_ms>`) if an erroneous IP spike occurred.

---

## 4. Revoking Sessions and Provider Access

### Revoke All Sessions for a User
In server code: `revokeUserSessions(userId)` (`src/server/auth/session.ts`).  
Via SQL:
```sql
UPDATE sessions SET revoked_at = <epoch_ms> WHERE user_id = '<user_id>' AND revoked_at IS NULL;
```
Also triggered automatically on password reset (`resetPassword`) and adding a password (`POST /api/auth/password/set` revokes all *other* sessions).

### Revoke a Single Session
```sql
UPDATE sessions SET revoked_at = <epoch_ms> WHERE id = '<session_id_sha256>' AND revoked_at IS NULL;
```

### Revoke Provider Access
1. Remove the `identities` row for `(user_id, provider)` (ensuring the user still has a password or another linked identity per FED-04).
2. If the provider supports token revocation / deauthorization callbacks (OPS-04, PLANNED), revoke the external grant at the provider.

---

## 5. Account Deletion and Data Retention

- **Account deletion (`users.status = 'deleted'`):**
  - `getSession()` and `loadSessionUser()` check `u.status = 'active'`, so setting `users.status = 'deleted'` and revoking `sessions` immediately terminates all access.
  - `user_emails`, `identities`, `sessions`, and `memberships` have `ON DELETE CASCADE` on `user_id` if hard-deleted.
- **Retention:**
  - `rate_events`: pruned after 24 hours (`pruneRateEvents()`).
  - `audit_events`: retains redacted security/audit trail (`ip_hash`, `user_id`, `type`, `ts`) for incident investigation; contains no passwords, codes, tokens, or session IDs.
  - `email_outbox`: retain delivery/bounce status per compliance policy; purge or redact `body_text`/`body_html` for `verify_code` and `password_reset` after expiry if required.

---

## 6. Escalation & Contacts

| Role | Responsibility | Contact |
|---|---|---|
| Identity / Auth Owner | Provider registrations, `provider_registry`, secret rotation | _Assign before prod_ |
| Backend On-Call | Server errors, DB migrations, session/rate-limit incidents | _Assign before prod_ |
| Mail / Deliverability Owner | SMTP, SPF/DKIM/DMARC, Apple private relay registration | _Assign before prod_ |
| Security Incident Lead | Breach response, `AUTH_SECRET` rotation, mass session revocation | _Assign before prod_ |
