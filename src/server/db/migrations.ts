/**
 * SQL migrations. Plain ANSI-style SQL (TEXT ids, INTEGER epoch-millisecond
 * timestamps) so the same schema ports to Postgres with minimal changes.
 *
 * Maps to the brief:
 *  AUTH-03  users, user_emails, identities, organizations, organization_domains,
 *           invitations, memberships (+ verification timestamps and status)
 *  AUTH-04  address_key = comparison key; address = exactly as entered
 *  MAIL-01  email_challenges (keyed digest, attempts, expiry, resend delay)
 *  MAIL-04  email_outbox (queue + dedupe key + delivery/bounce state)
 *  OPS-01   sessions (server-controlled, hashed id)
 *  OPS-03   audit_events (redacted)
 *  FED-01   provider_registry (owner, scopes, flags)
 *  FED-02   oauth_transactions (one-use state, PKCE verifier, nonce)
 */
export const migrations: { id: string; sql: string }[] = [
  {
    id: "001_init",
    sql: `
CREATE TABLE users (
  id            TEXT PRIMARY KEY,                -- immutable internal ID (uuid)
  display_name  TEXT,
  password_hash TEXT,                            -- Argon2id; NULL for provider-only accounts
  password_set_at INTEGER,
  status        TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended','deleted')),
  created_at    INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL
);

-- One row per address a person owns. "address" is kept exactly as entered
-- (display + delivery); "address_key" is the comparison form (AUTH-04).
CREATE TABLE user_emails (
  id           TEXT PRIMARY KEY,
  user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  address      TEXT NOT NULL,
  address_key  TEXT NOT NULL,
  domain_key   TEXT NOT NULL,
  purpose      TEXT NOT NULL CHECK (purpose IN ('personal','work')),
  verified_at  INTEGER,
  is_login     INTEGER NOT NULL DEFAULT 1,
  is_recovery  INTEGER NOT NULL DEFAULT 1,
  status       TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','removed')),
  created_at   INTEGER NOT NULL
);
-- Two enrollments can never both own the same active address.
CREATE UNIQUE INDEX ux_user_emails_active ON user_emails(address_key) WHERE status = 'active';
CREATE INDEX ix_user_emails_user ON user_emails(user_id);

-- A person can have several sign-in methods (provider identities).
CREATE TABLE identities (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider    TEXT NOT NULL,
  issuer      TEXT NOT NULL,                      -- validated issuer / provider namespace
  subject     TEXT NOT NULL,                      -- stable subject / person id
  email_hint  TEXT,                               -- contact SUGGESTION only, never proof
  display_hint TEXT,
  linked_at   INTEGER NOT NULL,
  last_used_at INTEGER,
  UNIQUE (provider, issuer, subject)
);
CREATE INDEX ix_identities_user ON identities(user_id);

CREATE TABLE organizations (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  status      TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','active','suspended')),
  first_admin_user_id TEXT REFERENCES users(id),
  admin_designated_at INTEGER,                    -- recorded designation (BIZ-01)
  created_at  INTEGER NOT NULL
);

CREATE TABLE organization_domains (
  id          TEXT PRIMARY KEY,
  org_id      TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  domain_key  TEXT NOT NULL,                      -- normalized lowercase ASCII
  status      TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','verified','suspended','review')),
  verified_at INTEGER,
  approved_subdomains TEXT NOT NULL DEFAULT '[]', -- explicit allow-list (JSON array)
  created_at  INTEGER NOT NULL
);
-- Only one organization can hold a verified claim on a domain.
CREATE UNIQUE INDEX ux_org_domain_verified ON organization_domains(domain_key) WHERE status = 'verified';
CREATE INDEX ix_org_domains_org ON organization_domains(org_id);

CREATE TABLE domain_challenges (
  id          TEXT PRIMARY KEY,
  org_id      TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  domain_key  TEXT NOT NULL,
  record_name TEXT NOT NULL,                      -- e.g. _webmasterstudio-verify.deftronic.org
  record_value TEXT NOT NULL,                     -- unique per org + domain
  expires_at  INTEGER NOT NULL,
  verified_at INTEGER,
  superseded_at INTEGER,
  created_at  INTEGER NOT NULL
);
CREATE UNIQUE INDEX ux_domain_challenge_value ON domain_challenges(record_value);

CREATE TABLE invitations (
  id          TEXT PRIMARY KEY,
  org_id      TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  email_key   TEXT NOT NULL,                      -- recipient (comparison form)
  email       TEXT NOT NULL,
  role        TEXT NOT NULL CHECK (role IN ('admin','member')),
  token_hash  TEXT NOT NULL UNIQUE,
  invited_by  TEXT REFERENCES users(id),
  expires_at  INTEGER NOT NULL,
  consumed_at INTEGER,
  revoked_at  INTEGER,
  created_at  INTEGER NOT NULL
);

CREATE TABLE memberships (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  org_id      TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  role        TEXT NOT NULL CHECK (role IN ('admin','member')),
  status      TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','active','suspended','removed')),
  work_email_id TEXT REFERENCES user_emails(id),  -- the proof this membership depends on
  source      TEXT NOT NULL CHECK (source IN ('invitation','approval','first_admin')),
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL,
  UNIQUE (user_id, org_id)
);
CREATE INDEX ix_memberships_org ON memberships(org_id);

-- A signup that has not finished. No password is stored here (AUTH-05).
CREATE TABLE enrollments (
  id          TEXT PRIMARY KEY,
  address     TEXT NOT NULL,
  address_key TEXT NOT NULL,
  domain_key  TEXT NOT NULL,
  mode        TEXT NOT NULL CHECK (mode IN ('personal','business')),
  org_id      TEXT REFERENCES organizations(id),
  status      TEXT NOT NULL CHECK (status IN ('pending','verified','completed','abandoned','blocked')),
  verified_at INTEGER,
  proof_hash  TEXT,                               -- one-time proof that allows "set password"
  proof_expires_at INTEGER,
  provider_identity_id TEXT,                      -- set when a provider sign-in started this enrollment
  created_at  INTEGER NOT NULL,
  expires_at  INTEGER NOT NULL
);
-- Two simultaneous enrollments cannot claim the same login address.
CREATE UNIQUE INDEX ux_enrollments_open ON enrollments(address_key, mode) WHERE status IN ('pending','verified');

-- One-time codes (MAIL-01). Only a keyed digest of the code is stored.
CREATE TABLE email_challenges (
  id          TEXT PRIMARY KEY,
  purpose     TEXT NOT NULL CHECK (purpose IN ('personal_signup','work_signup','work_verify','address_change')),
  enrollment_id TEXT REFERENCES enrollments(id) ON DELETE CASCADE,
  user_id     TEXT REFERENCES users(id) ON DELETE CASCADE,
  address_key TEXT NOT NULL,
  org_id      TEXT REFERENCES organizations(id),
  code_digest TEXT NOT NULL,
  attempts    INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 5,
  expires_at  INTEGER NOT NULL,
  resend_available_at INTEGER NOT NULL,
  superseded_at INTEGER,
  consumed_at INTEGER,
  created_at  INTEGER NOT NULL
);
-- Only the newest code for one subject + purpose + address can succeed.
CREATE UNIQUE INDEX ux_challenge_active ON email_challenges(COALESCE(enrollment_id, user_id), purpose, address_key)
  WHERE superseded_at IS NULL AND consumed_at IS NULL;

CREATE TABLE password_resets (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  address_key TEXT NOT NULL,
  token_hash  TEXT NOT NULL UNIQUE,
  expires_at  INTEGER NOT NULL,
  consumed_at INTEGER,
  created_at  INTEGER NOT NULL
);

CREATE TABLE sessions (
  id          TEXT PRIMARY KEY,                   -- sha256 of the cookie token (the token itself is never stored)
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  method      TEXT NOT NULL,                      -- 'password' or provider id
  remember    INTEGER NOT NULL DEFAULT 0,
  csrf_secret TEXT NOT NULL,
  auth_time   INTEGER NOT NULL,                   -- last strong authentication ("recent authentication")
  created_at  INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  idle_expires_at INTEGER NOT NULL,
  absolute_expires_at INTEGER NOT NULL,
  revoked_at  INTEGER,
  ip_hash     TEXT,
  user_agent  TEXT
);
CREATE INDEX ix_sessions_user ON sessions(user_id);

-- Rolling rate limits: one row per event, counted inside a time window.
CREATE TABLE rate_events (
  key TEXT NOT NULL,
  ts  INTEGER NOT NULL
);
CREATE INDEX ix_rate_events ON rate_events(key, ts);

-- Transactional email queue (MAIL-04): retries cannot create a second challenge
-- because every message carries a unique dedupe key.
CREATE TABLE email_outbox (
  id          TEXT PRIMARY KEY,
  kind        TEXT NOT NULL,
  to_address  TEXT NOT NULL,
  subject     TEXT NOT NULL,
  body_text   TEXT NOT NULL,
  body_html   TEXT NOT NULL,
  dedupe_key  TEXT NOT NULL UNIQUE,
  status      TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','sent','failed','bounced')),
  attempts    INTEGER NOT NULL DEFAULT 0,
  last_error  TEXT,
  transport   TEXT,
  created_at  INTEGER NOT NULL,
  sent_at     INTEGER,
  delivered_at INTEGER,
  bounced_at  INTEGER
);

-- OPS-03: redacted events. Never store passwords, codes, reset links, session ids or tokens.
CREATE TABLE audit_events (
  id        TEXT PRIMARY KEY,
  ts        INTEGER NOT NULL,
  type      TEXT NOT NULL,
  user_id   TEXT,
  ref       TEXT,
  ip_hash   TEXT,
  meta      TEXT NOT NULL DEFAULT '{}'
);
CREATE INDEX ix_audit_ts ON audit_events(ts);
CREATE INDEX ix_audit_user ON audit_events(user_id);

-- FED-01: every provider has an owner, scopes, environment and an on/off switch.
CREATE TABLE provider_registry (
  provider    TEXT PRIMARY KEY,
  enabled     INTEGER NOT NULL DEFAULT 0,
  owner       TEXT,
  app_id      TEXT,
  scopes      TEXT,
  environment TEXT NOT NULL DEFAULT 'test',
  approval_status TEXT NOT NULL DEFAULT 'not_started',
  callback_url TEXT,
  secret_expires_at INTEGER,
  last_test_at INTEGER,
  notes       TEXT,
  updated_at  INTEGER NOT NULL
);

-- FED-02: one-use OAuth transactions bound to the initiating browser.
CREATE TABLE oauth_transactions (
  state_hash  TEXT PRIMARY KEY,
  provider    TEXT NOT NULL,
  intent      TEXT NOT NULL CHECK (intent IN ('signin','link')),
  user_id     TEXT REFERENCES users(id) ON DELETE CASCADE,  -- set for link
  browser_hash TEXT NOT NULL,                     -- hash of the browser binding cookie
  code_verifier TEXT,
  nonce       TEXT,
  email_mode  TEXT,
  return_to   TEXT NOT NULL DEFAULT '/dashboard',
  expires_at  INTEGER NOT NULL,
  consumed_at INTEGER,
  created_at  INTEGER NOT NULL
);
`,
  },
  {
    id: "002_org_nominee",
    sql: `
-- BIZ-01: the onboarding operator records WHO is nominated as first administrator.
ALTER TABLE organizations ADD COLUMN nominee_email TEXT;
ALTER TABLE organizations ADD COLUMN nominee_email_key TEXT;
`,
  },
  {
    id: "003_email_changes",
    sql: `
-- MAIL-06 / BIZ-04: a signed-in person adding or replacing an address. Nothing changes until the code is confirmed.
CREATE TABLE email_changes (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind        TEXT NOT NULL CHECK (kind IN ('change','add_work')),
  new_address TEXT NOT NULL,
  new_key     TEXT NOT NULL,
  domain_key  TEXT NOT NULL,
  replace_email_id TEXT REFERENCES user_emails(id),
  blocked     INTEGER NOT NULL DEFAULT 0,   -- the new address already belongs to someone: behaves like a wrong code
  status      TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','done','abandoned')),
  created_at  INTEGER NOT NULL,
  expires_at  INTEGER NOT NULL
);
`,
  },
  {
    id: "004_oauth_engine",
    sql: `
-- FED-02: "remember me" travels with the one-use state so the session after a provider sign-in matches the choice.
ALTER TABLE oauth_transactions ADD COLUMN remember INTEGER NOT NULL DEFAULT 0;

-- FED-03: a provider sign-in for a person with no account yet. The identity waits here until the contact
-- address is proven by an emailed code (the provider's address is only a suggestion). Nothing grants access from this row.
CREATE TABLE pending_identities (
  id          TEXT PRIMARY KEY,
  provider    TEXT NOT NULL,
  issuer      TEXT NOT NULL,
  subject     TEXT NOT NULL,
  email_hint  TEXT,
  display_hint TEXT,
  created_at  INTEGER NOT NULL,
  expires_at  INTEGER NOT NULL
);
`,
  },
  {
    id: "005_oauth_reauth",
    sql: `
-- A provider-only person (no password) proves "recent authentication" by signing in with the provider again.
-- The table only holds ten-minute, one-use rows, so it is simply recreated with the wider intent list.
DROP TABLE oauth_transactions;
CREATE TABLE oauth_transactions (
  state_hash  TEXT PRIMARY KEY,
  provider    TEXT NOT NULL,
  intent      TEXT NOT NULL CHECK (intent IN ('signin','link','reauth')),
  user_id     TEXT REFERENCES users(id) ON DELETE CASCADE,
  browser_hash TEXT NOT NULL,
  code_verifier TEXT,
  nonce       TEXT,
  email_mode  TEXT,
  return_to   TEXT NOT NULL DEFAULT '/dashboard',
  expires_at  INTEGER NOT NULL,
  consumed_at INTEGER,
  created_at  INTEGER NOT NULL,
  remember    INTEGER NOT NULL DEFAULT 0
);
`,
  },
];
