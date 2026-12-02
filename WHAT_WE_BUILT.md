# WebMasterStudio Authentication: what was built and how

This document explains what has been built, which methods and algorithms are used for each security job, and how each journey flows. Diagrams are written in Mermaid, so they render on GitHub, in VS Code (Markdown preview with a Mermaid extension) and in most Markdown viewers.

Status date: 2 December 2026. Source of requirements: *WebMasterStudio Authentication implementation brief* (49 tasks, 12 acceptance cases).

---

## 1. The big picture

### 1.1 What the application does

A visitor can sign in or create an account in four ways, and a company can control who gets access to its workspace.

- **Personal email and password.** Prove the mailbox with a 6-digit code, then choose a password.
- **Business email.** Prove the work mailbox with a code, and match its domain to a company that has proved it owns the domain. Access is only given after an invitation or an administrator's approval.
- **Provider sign-in.** Google, Microsoft, GitLab and Discord are live. 15 more buttons are drawn but not connected.
- **Company administration.** Domain proof by DNS record, invitations, roles, member removal.

### 1.2 Technology used

| Part | Technology | Why it is used |
|---|---|---|
| Web framework | Next.js 16.4.6 (App Router), React 19, TypeScript | Pages and API routes in one project |
| Styling | Tailwind CSS 4 | Responsive layout, sizes in `rem` so the whole page scales |
| Database | SQLite through Node's built-in `node:sqlite` (WAL mode, foreign keys on) | Simple SQL file database. The schema is plain SQL and can move to Postgres later |
| Password hashing | Argon2id (`@node-rs/argon2`) | Current best-practice password hash |
| OAuth / OpenID Connect token checks | `jose` | Verifies provider ID-token signatures |
| Email sending | `nodemailer` over SMTP (Gmail account for the demo) | Delivers codes and links |
| Domain classification | `tldts` (Public Suffix List) | Rejects public suffixes such as `co.uk` as company domains |
| Hosting (demo) | Windows IIS as reverse proxy (URL Rewrite + ARR) in front of `next start` on port 3001 | One public address, HTTPS on port 443 |
| HTTPS certificate | Let's Encrypt through Posh-ACME (DNS-01 challenge) on a free DuckDNS name | Trusted certificate even though the server has a private IP |

### 1.3 System overview

```mermaid
flowchart LR
    U["Visitor's browser"]
    subgraph IIS["Windows IIS (HTTPS 443, HTTP 8080)"]
      PX["Reverse proxy (ARR + URL Rewrite)"]
    end
    subgraph APP["Next.js app (port 3001)"]
      UI["Pages: sign-in, account, company, invite, reset"]
      API["API routes /api/auth, /api/account, /api/orgs"]
      SVC["Auth services: codes, sessions, passwords, companies"]
      OA["OAuth engine + 4 provider adapters"]
      MQ["Mail queue"]
    end
    DB[("SQLite database")]
    SMTP["SMTP (Gmail)"]
    IDP["Google / Microsoft / GitLab / Discord"]
    DNS["Company DNS"]

    U -->|"https"| PX --> UI
    UI --> API --> SVC
    API --> OA
    SVC --> DB
    OA --> DB
    SVC --> MQ --> SMTP
    MQ --> DB
    OA <-->|"authorization code + PKCE"| IDP
    SVC -->|"TXT lookup"| DNS
    U -.->|"redirected to sign in"| IDP
```

---

## 2. Methods and algorithms used (what protects what)

| Job | Method used | Where it is applied | Details |
|---|---|---|---|
| **Store passwords** | **Argon2id** | Password sign-up, password reset, adding a password | Memory 19,456 KiB (19 MiB), 2 passes, 1 lane. Salt is generated per password and stored inside the hash string. Passwords are first normalised with Unicode **NFKC**, so the same passphrase typed on different keyboards matches |
| **Password rules** | Length 15 to 256 characters, no composition rules | New passwords | Paste and password managers allowed. Rejects a built-in list of common passwords and repeated characters |
| **Leaked-password check** | **Have I Been Pwned "Pwned Passwords" range API with k-anonymity** | New passwords | Only the first 5 characters of the password's **SHA-1** are sent, never the password. Lookup times out after 2.5 s and fails open (an outage never blocks sign-up) |
| **Hide whether an account exists** | Equal responses plus a dummy Argon2 check | Sign-in, forgot password, sign-up start | Wrong password and unknown email give the same message, and an unknown account still burns an Argon2 verification so the timing looks the same |
| **One-time email codes** | `crypto.randomInt`, 6 digits | Sign-up, work-email check, address change | Secure random generator. 10-minute lifetime, 5 attempts, 60-second resend delay |
| **Storing codes** | **HMAC-SHA-256** keyed with `AUTH_SECRET` | Code storage | The code itself is never stored. The digest also includes the person or enrollment, purpose, exact address and organization, so a personal code cannot finish a work, reset or different-address step |
| **Stopping code races** | `BEGIN IMMEDIATE` SQL transaction | Code issue and verify | The newest code can succeed only once, even if two submissions arrive at the same moment. A resend marks the old code as superseded |
| **Rolling rate limits** | Counted events per address and per source, in the database | Sends, verifies, sign-ins, recovery, OAuth callbacks | Limits are keyed by address and by source (not by code), so resending cannot reset them. See section 2.1 |
| **Source identification** | **HMAC-SHA-256** of the IP address, cut to 24 characters | Rate limits, audit log, sessions | Raw IP addresses are never stored. In production the `X-Forwarded-For` header is trusted only when `TRUST_PROXY=1` |
| **Sessions** | Random 32-byte token in the cookie, **SHA-256** of it in the database | Every signed-in request | A database leak does not hand out working sessions. A new token is created at every sign-in |
| **Session cookie** | `HttpOnly`, `Secure` + `__Host-` prefix (production), `SameSite=Lax` | Cookie | Remember me makes a persistent cookie. Otherwise it ends with the browser session |
| **Session lifetime** | Idle and absolute limits | Sessions | Normal: 30 min idle, 12 h absolute. Remember me: 7 days idle, 30 days absolute |
| **Recent sign-in (fresh auth)** | `auth_time` stored on the session, 10-minute window | Linking, unlinking, adding a password, changing email, managing domains | Required before sensitive actions. A provider can also be used to re-confirm |
| **CSRF protection** | JSON-only requests + `Origin` check + `Sec-Fetch-Site` check + per-session CSRF token header (`x-csrf-token`) | All state-changing endpoints | A cross-site form cannot send JSON without a CORS preflight |
| **Password reset link** | 32-byte random token, **SHA-256** stored, single use, 30 minutes | Forgot password | After a reset, old sessions and old links are invalidated and the owner is notified |
| **Sign-up proof ("set a password" step)** | 32-byte random proof, **SHA-256** stored, 15 minutes, compared with a constant-time check | Between code verification and password creation | An abandoned sign-up cannot leave a usable password behind |
| **Invitation link** | 32-byte random token, **SHA-256** stored, 7 days, single use | Company invitations | Bound to the organization, recipient address and role |
| **Constant-time comparison** | `crypto.timingSafeEqual` | Hash and token comparisons, operator token | Prevents timing leaks |
| **Email comparison** | Domain lowercased and converted to ASCII (punycode); local part kept exactly as typed | Everywhere an address is compared | `Alex@Deftronic.ORG` and `Alex@deftronic.org` match. `alex@`, `Alex@` and `alex+tag@` stay separate mailboxes |
| **OAuth sign-in** | **Authorization code flow with PKCE (S256)** | Provider sign-in | See section 4.4 |
| **OAuth state** | 32 random bytes, stored as SHA-256, one use, 10 minutes, tied to the browser by a short-lived HttpOnly cookie | Provider sign-in | Stops a callback replayed from another browser |
| **ID-token validation** | `jose` `jwtVerify`: RS256 signature from the provider's key set (JWKS), audience, expiry (60 s clock tolerance), issuer check, nonce check | Google, Microsoft, GitLab | Fails closed on any mismatch |
| **Plain OAuth profile** | Server-side code exchange, then the provider's user-info endpoint | Discord | Tokens are used once and never stored |
| **Which identity is "the same person"** | Provider + issuer + provider's permanent subject ID | Provider sign-in | Display name changes or a missing email do not matter. Equal subject IDs from different issuers never merge |
| **Provider email** | Treated as a suggestion only | Provider sign-up | A new person must still prove the address with a code. An address that already exists leads to "sign in first, then link". Microsoft email is never treated as verified |
| **Return-to protection** | Only local paths allowed | After sign-in | Blocks `//`, `/api`, backslashes and control characters |
| **Company domain proof** | DNS **TXT** record `_webmasterstudio-verify.<domain>` with value `wms-verify=<32 random hex>` | Company set-up | Value is unique per organization and domain, expires in 7 days. A value copied from another organization fails |
| **Company domain rules** | Public Suffix List (`tldts`) + consumer-mailbox list | Business mode | Rejects `gmail.com`, `outlook.com`, `icloud.com`, Apple private relay, public suffixes. Lookalike domains and unapproved subdomains do not match |
| **Operator actions** | Operator user name + password (Argon2id hash in the server settings, never the password), then a signed HttpOnly `SameSite=Strict` cookie valid for 1 hour (HMAC-SHA-256). Scripts can still use the shared secret in the `x-ops-token` header | Creating organizations, suspending or approving domains | Used by our own onboarding team, not by customers. Sign-in is limited to 8 tries per 15 minutes per source, state-changing calls also pass the same-origin check, and the screen is not indexed |
| **Email delivery** | Queue table with a unique `dedupe_key`, up to 5 attempts | All mail | Retrying a queued message cannot create a second code |
| **Audit trail** | `audit_events` table, redacted | About 35 event types | No passwords, codes, reset links, session IDs or provider tokens are written |
| **Database safety** | WAL journal, foreign keys on, 5 s busy timeout, migrations applied at open | SQLite | Atomic changes use `BEGIN IMMEDIATE` and no `await` inside a transaction |

### 2.1 Rate limits in use

| Action | Per address | Per source |
|---|---|---|
| Send a code | 5 per hour | 20 per hour |
| Verify a code | 15 per hour | 60 per hour |
| Sign in | 10 per 15 minutes | 40 per 15 minutes |
| Password recovery request | 3 per hour | 15 per hour |
| OAuth callback | | 60 per 10 minutes |

### 2.2 Standards followed

- **OWASP**: password storage (Argon2id), session management, CSRF.
- **NIST SP 800-63B**: long passphrases, no composition rules, Unicode normalisation, breach screening.
- **RFC 7636**: PKCE with S256.
- **OpenID Connect Core**: signature, issuer, audience, expiry and nonce checks.
- **HIBP Pwned Passwords**: k-anonymity range queries.

---

## 3. Data model

```mermaid
erDiagram
    users ||--o{ user_emails : "has addresses"
    users ||--o{ identities : "has provider logins"
    users ||--o{ sessions : "has sessions"
    users ||--o{ memberships : "belongs to companies"
    users ||--o{ password_resets : "requests"
    users ||--o{ email_changes : "changes address"
    organizations ||--o{ memberships : "has members"
    organizations ||--o{ organization_domains : "claims domains"
    organizations ||--o{ invitations : "sends"
    organization_domains ||--o{ domain_challenges : "proved by"
    enrollments ||--o{ email_challenges : "verified by codes"
    enrollments ||--o| pending_identities : "started from provider"

    users {
        text id "never changes"
        text status
        text password_hash "Argon2id, optional"
    }
    user_emails {
        text address "as typed"
        text address_key "comparison form"
        int verified_at
        text purpose "personal or work"
    }
    identities {
        text provider
        text issuer
        text subject "provider's stable ID"
    }
    sessions {
        text id "SHA-256 of cookie token"
        int auth_time
        int idle_expires_at
        int absolute_expires_at
    }
    organizations {
        text name
        text status "pending, active, suspended"
    }
    organization_domains {
        text domain_key
        text status "pending, verified, review, suspended"
    }
    memberships {
        text role "admin or member"
        text status "pending, active, suspended, removed"
    }
    invitations {
        text token_hash "SHA-256"
        text role
        int expires_at
        int consumed_at
    }
    enrollments {
        text address_key
        text mode "personal or business"
        text status "pending, verified, completed, abandoned, blocked"
        text proof_hash "SHA-256"
    }
    email_challenges {
        text purpose
        text code_digest "HMAC-SHA-256"
        int attempts
    }
```

Other tables: `rate_events` (rolling limits), `email_outbox` (mail queue), `audit_events` (redacted log), `oauth_transactions` (state, PKCE verifier, nonce), `provider_registry` (created, not yet used), `schema_migrations`.

---

## 4. Journeys

### 4.1 Personal sign-up and later sign-in (AUTH-05, MAIL-01, MAIL-02)

```mermaid
sequenceDiagram
    autonumber
    actor V as Visitor
    participant UI as Browser
    participant API as Server
    participant DB as Database
    participant M as Mail queue / SMTP

    V->>UI: Create account, types email
    UI->>API: POST /api/auth/email/start
    API->>DB: Create enrollment (pending), issue code (HMAC digest only)
    API->>M: Queue mail with dedupe key
    M-->>V: 6-digit code by email
    API-->>UI: masked address, resend delay 60 s
    V->>UI: Types the code
    UI->>API: POST /api/auth/email/verify
    API->>DB: Check digest, 5 attempts, 10 minutes, mark verified
    API-->>UI: one-time proof
    V->>UI: Chooses password (15+ characters)
    UI->>API: POST /api/auth/signup/complete (proof + password)
    API->>API: Normalise NFKC, common list, Pwned k-anonymity check
    API->>DB: Hash with Argon2id, create user, email verified, session
    API-->>UI: Signed in (new session cookie)
    Note over V,API: Later visits: email + password only. An unchanged verified address needs no new code.
```

### 4.2 Sign-in with email and password (AUTH-05, OPS-01)

```mermaid
flowchart TD
    A["Enter email and password"] --> B{"Rate limit ok?"}
    B -- no --> X["Too many attempts, wait"]
    B -- yes --> C{"Account exists and verified?"}
    C -- no --> D["Burn a dummy Argon2 check"] --> E["Same neutral message: invalid email or password"]
    C -- yes --> F{"Argon2id verify"}
    F -- wrong --> E
    F -- right --> G["Create NEW session: random token in cookie, SHA-256 in DB"]
    G --> H["Set cookie: HttpOnly, Secure, SameSite=Lax"]
    H --> I["Dashboard"]
```

### 4.3 Forgot password (MAIL-05)

```mermaid
sequenceDiagram
    autonumber
    actor V as Visitor
    participant API as Server
    participant DB as Database
    participant M as Mail

    V->>API: Forgot password, enters email
    API-->>V: Always the same message: "If this account exists, we sent instructions"
    alt Account has a password and a verified address
        API->>DB: Store SHA-256 of a 32-byte token (30 min, single use)
        API->>M: Send reset link
    else Account is provider-only
        API->>M: Send mail telling the owner to use their linked provider
    else Unknown address
        Note over API: Nothing is sent
    end
    V->>API: Opens link, chooses new password
    API->>DB: Token valid and unused? Hash new password with Argon2id
    API->>DB: Revoke all old sessions and old reset links
    API->>M: Send "your password was changed" notice
    API-->>V: Must sign in normally (no automatic sign-in)
```

A mailbox-verification code can never reset a password.

### 4.4 Provider sign-in (FED-02, FED-03, IDP-01, IDP-02, IDP-07, IDP-13)

```mermaid
sequenceDiagram
    autonumber
    actor V as Visitor
    participant B as Browser
    participant S as WebMasterStudio server
    participant P as Provider (Google, Microsoft, GitLab, Discord)

    V->>B: Clicks the provider button
    B->>S: GET /api/auth/oauth/{provider}/start
    S->>S: Create state, PKCE verifier, nonce, browser-binding cookie value
    S->>S: Store only SHA-256 of state and binding (10 min, one use)
    S-->>B: Redirect to provider with code_challenge (S256), state, nonce
    B->>P: Visitor logs in and approves
    P-->>B: Redirect back with code and state
    B->>S: GET /api/auth/oauth/{provider}/callback
    S->>S: Rate limit, state found and unused, browser cookie matches
    S->>P: Exchange code + PKCE verifier (server to server, 10 s timeout)
    P-->>S: ID token or access token
    alt OpenID Connect (Google, Microsoft, GitLab)
        S->>S: jose: RS256 signature, audience, expiry, issuer, nonce
    else Plain OAuth2 (Discord)
        S->>P: Read user info with the access token
    end
    S->>S: Tokens used once, never stored
    S->>S: Find identity by provider + issuer + subject
    alt Known identity
        S-->>B: New session, go to dashboard
    else Address already belongs to someone
        S-->>B: Back to sign-in: "sign in to your existing account, then link"
    else New person
        S->>S: Save pending identity, start email-code verification
        S-->>B: Code dialog, then account is created without a password
    end
```

What happens at the end of the provider trip:

```mermaid
flowchart TD
    R["Provider confirmed the person"] --> K{"Identity already linked?"}
    K -- yes --> S1["Sign in to that same account"]
    K -- no --> E{"Provider gave an email?"}
    E -- no --> NE["no_email: cannot continue yet (planned fix: ask for an address)"]
    E -- yes --> T{"Address already registered?"}
    T -- yes --> L["link_required: sign in first, then link in Connected accounts"]
    T -- no --> Mode{"Business mode with a consumer mailbox?"}
    Mode -- yes --> CD["consumer_domain: use Personal mode or a separate work address"]
    Mode -- no --> C["Verify the address with an emailed code"] --> N["Create account (no password) and session"]
```

### 4.5 Link and unlink a provider (FED-04)

```mermaid
flowchart LR
    A["Signed in"] --> B["Account page: Connected accounts"]
    B --> C{"Recent sign-in within 10 min?"}
    C -- no --> D["Re-confirm with password or a linked provider"] --> E
    C -- yes --> E["Link: provider login with fresh authorization"]
    E --> F{"Provider identity already used by another user?"}
    F -- yes --> G["identity_in_use: refused"]
    F -- no --> H["Identity linked (uniqueness enforced by the database)"]
    B --> U["Unlink"]
    U --> V{"Another working sign-in method remains?"}
    V -- no --> W["Refused: last method protected"]
    V -- yes --> X["Unlinked and audited"]
```

### 4.6 Company access (BIZ-01 to BIZ-06)

A company workspace needs **all** of these. Having the right email domain alone gives nothing.

```mermaid
flowchart TD
    A["Visitor chooses Business email"] --> B{"Domain is a company candidate?"}
    B -- "Gmail, Outlook, iCloud, Apple relay, public suffix" --> P["Offer Personal mode or a separate work address"]
    B -- yes --> C["Code sent to the exact work address"]
    C --> D["Work email verified"]
    D --> E{"Exact domain proved by DNS for a company?"}
    E -- no --> F["Domain not registered: show set-up or contact administrator"]
    E -- yes --> G{"Invitation accepted or administrator approved?"}
    G -- no --> H["Awaiting company approval, company data stays closed"]
    G -- yes --> I["Business access active with the assigned role"]
    I --> J["Role and membership checked again on EVERY company request"]
```

First administrator and domain proof:

```mermaid
sequenceDiagram
    autonumber
    actor OP as Onboarding operator
    actor AD as Nominated administrator
    participant S as Server
    participant D as Company DNS

    OP->>S: Create organization on the Operator screen (name, domain, nominee email)
    S-->>OP: Organization pending, nobody is administrator yet
    AD->>S: Signs up with the work email, confirms the code
    AD->>S: Adds domain on the company page
    S-->>AD: Record name _webmasterstudio-verify.company.com and value wms-verify=...
    AD->>D: Adds the TXT record
    AD->>S: Click "Check DNS"
    S->>D: Look up TXT records
    D-->>S: Records
    alt Exact value found at the exact name
        S->>S: Domain verified, work email verified, designation recorded
        S-->>AD: First administrator role granted
    else Value belongs to another organization or two claims clash
        S-->>AD: Sent to review, no access
    else Not found yet
        S-->>AD: Try again later (DNS delay)
    end
```

Offboarding: when a member is removed, a domain is suspended, or a work address is removed, the server re-checks the affected memberships. The person loses that company on the next protected request, even in an already-open session. Their personal account and other companies are untouched.

### 4.6a Company onboarding as a story: SoftSuave joins (step by step)

Characters: **us** (the operator who runs WebMasterStudio), **Jothi** (SoftSuave's first administrator, `jothi@softsuave.org`) and **Priya** (a colleague, `priya@softsuave.org`).

| Step | Who | Where | What happens |
|---|---|---|---|
| 1 | Operator | The **Operator screen** at `/operator` (user name and password; not linked from any public page) | We type the company name, domain and administrator email and click **Create company**. The screen shows the setup link and a ready message to send. We create the company "SoftSuave" with the domain `softsuave.org` and name Jothi as first administrator. We send Jothi the link `/org/<company id>`. Nobody has any power yet |
| 2 | Jothi | Home page, **Business email** | He enters `jothi@softsuave.org`, receives a 6-digit code in that inbox, types it and sets a password. The app shows **Work email verified** |
| 3 | Jothi | The company link | He sees **Company set-up** with the domain and a DNS TXT record (name `_webmasterstudio-verify.softsuave.org`, value `wms-verify=<random>`) |
| 4 | Jothi or whoever manages the domain's DNS (GoDaddy for softsuave.org) | DNS provider, then **Check DNS** | The record is added (Name field only `_webmasterstudio-verify`). Jothi clicks **Check DNS**. The status becomes **verified** and Jothi becomes the administrator |
| 5 | Jothi (administrator) | Same page, now with **Members** and **Invitations** tabs | He types `priya@softsuave.org`, picks a role and sends the invitation |
| 6 | Priya | Her inbox, then the sign-up page | She gets an email with a link, signs up in Business mode with that exact email, verifies the code and opens the invite link |
| 7 | Priya | Dashboard | The invitation is accepted once. The dashboard lists SoftSuave with her role |

```mermaid
flowchart TD
    A["Operator creates SoftSuave and names Jothi as first administrator"] --> B["Jothi signs up in Business mode with his work email"]
    B --> C["Code arrives in his inbox: Work email verified"]
    C --> D["Jothi opens the company page: Company set-up"]
    D --> E["Domain owner adds the TXT record in DNS"]
    E --> F["Jothi clicks Check DNS"]
    F --> G{"Record found?"}
    G -- "not yet, try again later" --> E
    G -- yes --> H["Domain verified: Jothi becomes administrator"]
    H --> I["Dashboard shows: You are an administrator of SoftSuave, Open admin panel"]
    I --> J["Jothi invites Priya by email, with a role"]
    J --> K["Priya signs up in Business mode and verifies her work email"]
    K --> L["Priya opens the invite link"]
    L --> M["Priya is a member of SoftSuave"]
```

What the invitation checks (all must be true): the link is valid, unused, not cancelled and not expired (7 days); the person's verified work email is exactly the invited address; the company's domain is verified; the company is active.

**Right email in the right place (validation).**

| Where | Rule | Message the person sees |
|---|---|---|
| Business email (sign-up and sign-in) | Only a company address. Gmail, Outlook, iCloud, Yahoo and similar are refused | "Business email needs a company address. Gmail, Outlook, iCloud and similar personal addresses go in Personal email." with buttons **Use Personal email** or **Enter a different work address** |
| Personal email (sign-up) | An address on a **registered, verified company domain** is refused. Free mailboxes and any other personal or custom domain are accepted, as the brief requires | "<domain> is a company address (<company>). Choose Business email to use it." with buttons **Use Business email** or **Enter a personal address** |
| Every email box | Must look like an address | "Enter a valid email address, like name@company.com." |
| Invite box (administrator) | Only a company address, and only on a verified domain of that company | "Invite a company email address. Gmail, Outlook, iCloud and similar personal addresses can't join a company." or "Only addresses on your verified domain(s) can be invited: ..." |

The checks run in the browser first (instant message, no request) and again on the server, which is the one that counts. The list of free-mailbox domains is shared by both (`src/lib/consumer-domains.ts`).

**Sending an invitation shows progress.** While the invitation and its email are being sent, the box and role list are disabled and the button shows a spinner with "Sending email…". It cannot be pressed twice.

**The invitation email.** When an administrator sends an invitation, the server emails the invited address straight away (through the mail queue, so a retry never sends a second link):

- Subject: "You are invited to <company> on WebMasterStudio".
- Body: who invited them, the company and role, and an **Accept invitation** button. The link looks like `https://webmaster-demo.duckdns.org/invite?token=<random>`.
- The link works once, expires in 7 days, and only the invited address can use it. Only a hash of the token is stored. Sending a new invitation to the same address cancels the older one.
- The administrator sees: "Invitation emailed to <address>. The email has a link that works once and expires in 7 days."
- The address must be on a domain the company has already verified.

What the invited person does with the link: if they are signed out, the invite page keeps the link in that browser tab only (session storage), sends them to sign in or create an account with Business email, and brings them back to the invite page automatically. They then click **Accept invitation**. The saved link is removed once it is used or found invalid.

What other people get:

| Person | Result |
|---|---|
| Has an `@softsuave.org` email but was not invited | Work email verified, **Awaiting company approval**, no access |
| Uses Gmail or Outlook in Business mode | Offered Personal mode or a separate work email |
| Uses a look-alike domain (`softsuave.com`, `soft-suave.org`) | No match, no access |
| Someone else opens Priya's invitation | Refused. It only works for the invited email |

Why each part exists: the **email code** proves the mailbox, the **DNS record** proves the company owns the domain, **naming the nominee** stops strangers claiming administrator, and the **invitation** stops people with the right email ending from joining. All of them are needed.

Screens involved: the company page (`src/app/org/[orgId]`) works for the nominee before verification (Domains tab only) and for administrators afterwards. The dashboard shows an **Open admin panel** banner and button to every active company administrator.

**Demo shortcut.** Real domain proof needs access to the company's DNS. For demos, `deploy/demo-verify-company.mjs <domain>` marks a company's domain as verified and activates its nominated administrator, doing exactly what the app does after a successful Check DNS but without the DNS lookup. It writes `demo: true` into the audit log. Never use it for a real customer. SoftSuave (`softsuave.org`) was marked verified this way in the demo database. Its administrator is now **Sudharsan** (`sudharsan.senthil@softsuave.org`), set with `deploy/demo-set-company-admin.mjs` (the previous administrator was removed from the company; their account still exists).

### 4.6b Operator (super admin) screen

The operator screen is how our onboarding team creates a company. It replaces the old command.

- **Address:** `https://webmaster-demo.duckdns.org/operator`. It is not linked from any public page and is hidden from search engines.
- **Sign-in:** the operator user name and password from the server settings (`OPERATOR_USERNAME` and `OPERATOR_PASSWORD_HASH_B64` in `.env.local`). Only an Argon2id hash is stored. Set or change them with `node deploy\set-operator-password.mjs <username> <password>`, then redeploy.
- **After sign-in** the server sets a signed, HttpOnly, `SameSite=Strict` cookie (`__Host-` prefix in production) valid for one hour. Sign-in allows 8 tries per 15 minutes per source, and every state-changing call also passes the same-origin check.
- **What the screen does:** create a company (name, domain, first administrator's work email), show the setup link with **Copy link** and **Copy a ready message to send**, and list every company with its company status, domain status and **Copy setup link**.
- **What it never does:** give anybody access. A company it creates stays **pending** until the nominated person verifies their work email and the domain is proved with DNS.

```mermaid
flowchart LR
    A["Operator opens /operator"] --> B{"Signed in?"}
    B -- no --> C["User name and password"]
    C --> D{"Correct? (rate limited)"}
    D -- no --> C
    D -- yes --> E["Signed cookie, 1 hour"]
    B -- yes --> E
    E --> F["Create company: name, domain, first administrator's email"]
    F --> G["Company is PENDING, no access for anyone"]
    G --> H["Operator copies the setup link or ready message"]
    H --> I["Sent to the first administrator, who continues with section 4.6a"]
```

**When the operator creates a company**
- The nominated administrator is **emailed automatically**: "Set up <company> on WebMasterStudio", with the four steps and an **Open company set-up** button. The operator screen says "We emailed the set-up link to <address>" and still shows the link to copy, in case the email lands in spam.
- A company that **already exists for that domain** is refused with a clear message, for example: `A company already exists for softsuave.org: "SoftSuave" (active). Open it from the list instead of creating it again.`
- The operator screen checks the three boxes before sending and says what to fix: company name missing, domain written wrongly (`http://`, `@`, spaces), a free mailbox domain such as gmail.com used as a company domain, an administrator email that is not on that domain, or an invalid email.

Example: company **Acme** (`acme.com`), first administrator **Ravi** (`ravi@acme.com`), colleague **Meena** (`meena@acme.com`).

1. The operator creates Acme on `/operator` and sends Ravi the setup link.
2. Ravi signs up in Business mode with `ravi@acme.com` and confirms the 6-digit code.
3. Ravi opens the setup link, adds the TXT record `_webmasterstudio-verify.acme.com` at his DNS provider, and clicks **Check DNS**.
4. When the domain is **verified**, Ravi becomes administrator. His dashboard shows **Open admin panel**.
5. Ravi invites Meena. She signs up in Business mode with `meena@acme.com`, confirms the code and opens the invitation link.
6. Meena is a member of Acme only.

Checked on the live site on 2 December 2026: the page loads; signing in with a wrong password gives 401 and the right one gives 200; the company list needs the sign-in (403 without it); sign-out removes access. The live data holds one company, SoftSuave (`softsuave.org`), already marked verified for the demo.

**Open decision.** Today a person from a company whose domain is **not** registered or verified can still create an account in Business mode. They see "Work email verified" and "domain not registered yet", and they get no company access. The brief allows this (acceptance case 06). If the owner prefers that such people cannot create an account at all, Business sign-up can instead refuse an unregistered company domain and point the person to Personal email or to their administrator.

### 4.7 Change an email address (MAIL-06)

```mermaid
flowchart TD
    A["Account page: change or add address"] --> B["Fresh sign-in required"]
    B --> C["Code sent to the NEW address"]
    C --> D{"Code correct?"}
    D -- no --> E["Old address stays in use"]
    D -- yes --> F["New address verified, recovery routing switches"]
    F --> G["Notice mail to the OLD address"]
    F --> H{"Was a work address replaced or removed?"}
    H -- yes --> I["Memberships that depended on it are suspended until re-confirmed"]
```

### 4.8 Session life (OPS-01)

```mermaid
stateDiagram-v2
    [*] --> Active: sign-in creates a new session
    Active --> Active: request within the idle window (window slides at most once a minute)
    Active --> Expired: idle limit passed (30 min, or 7 days with Remember me)
    Active --> Expired: absolute limit passed (12 h, or 30 days with Remember me)
    Active --> Revoked: sign-out, password reset or membership removal
    Expired --> [*]
    Revoked --> [*]
    note right of Active
        Sensitive actions also need
        a sign-in within the last 10 minutes
    end note
```

### 4.9 Email delivery queue (MAIL-04)

```mermaid
flowchart LR
    A["Journey needs a mail"] --> B["INSERT into email_outbox with dedupe_key"]
    B --> C{"Same dedupe_key already queued?"}
    C -- yes --> D["Reuse it: no second code or message"]
    C -- no --> E["Row status = queued"]
    E --> F["Sender claims the row (attempts + 1)"]
    F --> G{"SMTP accepted?"}
    G -- yes --> H["status = sent"]
    G -- no --> I{"5 attempts used?"}
    I -- no --> E
    I -- yes --> J["status = failed, error recorded"]
```

In development there is no SMTP: mails are kept in the table and can be read at `/api/dev/outbox`. That route is disabled in production.

---

## 5. Screens

| Screen | What it does |
|---|---|
| Home / Sign in | Personal and Business email modes, password, Remember me, Forgot password, Email verification button, Create account, provider buttons (4 live, 15 shown as "Not available yet") |
| Email verification pop-up | Masked address, code field (paste and autofill), Verify, Resend (60 s), Change email, then set password |
| Reset password page and pop-up | Neutral message, then a page opened from the emailed link to choose a new password |
| Re-confirm pop-up | Asks for the password (or a provider) before sensitive actions |
| Account | Email addresses (add, change, remove), connected providers (link, unlink), add a password |
| Company page | Domains and DNS record, Check DNS, invitations, members and roles |
| Invite page | Accepts an invitation link while signed in |
| Dashboard | Shows who is signed in, session details and company memberships |
| Operator screen (`/operator`) | For our onboarding team only. Sign in with the operator user name and password, create a company (name, domain, first administrator's email), copy the setup link or a ready message, and see all companies with their status. Hidden from search engines |

The page is sized in `rem` units and the root text size follows the window, so the card scales to fit the screen without scrolling on desktop. Phones use a stacked layout.

---

## 6. Hosting and operations

```mermaid
flowchart TD
    subgraph Windows["Windows server 192.168.13.199"]
      T["Scheduled task 'WebMasterStudio app' (runs at start-up, as SYSTEM)"] --> N["node: next start -H 127.0.0.1 -p 3001"]
      I["IIS site: http 8080, https 443 with Let's Encrypt certificate"] -->|"reverse proxy"| N
      N --> D[("data/prod.db")]
    end
    PA["Posh-ACME + DuckDNS token"] -->|"DNS-01 challenge (every ~60 days)"| LE["Let's Encrypt"]
    LE --> I
    Dev["Developer: deploy/redeploy.ps1 (stop, build, start)"] --> T
```

Key settings: `AUTH_URL` (public https address), `AUTH_SECRET` (keyed digests), `TRUST_PROXY=1` (behind IIS), `DATABASE_PATH` (separate production database), `SMTP_*` and `MAIL_FROM`, `OAUTH_<ENV>_CLIENT_ID` / `OAUTH_<ENV>_CLIENT_SECRET` per provider. Secrets live only in git-ignored `.env.local` / `.env.production.local`.

Scripts in `deploy/`:

| File | Purpose |
|---|---|
| `setup-iis.ps1` | One-time: IIS site, proxy, firewall rule, start-up task |
| `setup-https.ps1` | One-time (renew every ~60 days): certificate, port 443 binding, switch the app to https |
| `redeploy.ps1` | After any code change: stop, build, start |
| `set-operator-password.mjs` | Sets or changes the operator user name and password (stores only the hash in `.env.local`) |
| `demo-set-company-admin.mjs` | Demo only: makes a named person the administrator of a company (creates the account with a hashed password if needed, removes other administrators of that company) |
| `demo-verify-company.mjs` | Demo only: marks a company's domain verified and activates its first administrator without real DNS |
| `start-prod.cmd` | What the scheduled task runs |

---

## 7. Where each brief task stands

| Section | Done | Partly | Not done |
|---|---|---|---|
| AUTH (6) | 5 | 1 (AUTH-02 only 4 of 19 buttons live) | 0 |
| MAIL (6) | 5 | 1 (MAIL-04 no company domain DKIM/DMARC, no bounce webhook) | 0 |
| BIZ (6) | 4 | 2 (BIZ-02 real DNS not tested, BIZ-06 domain transfer) | 0 |
| FED (5) | 3 | 2 (FED-01 registry table unused, FED-04 no unlink notice mail) | 0 |
| IDP (19) | 1 (Google) | 3 (Microsoft, Discord, GitLab) | 15 |
| OPS (4) | 1 | 2 (passkeys, monitoring and alerts) | 1 (deletion, revocation, privacy pages) |
| QA (3) | 0 | 1 | 2 |
| **Total (49)** | **19** | **12** | **18** |

The 12 acceptance cases are built into the app. Automated checks exist in `qa/`, and the latest recorded run is in `docs/QA_RESULTS.md`.

Known gaps and next steps:

0. The operator screen has one shared operator account. Later: several named operators, an audit of who created which company, and emailing the setup link to the administrator automatically.

1. Missing-email path for Discord, GitLab and Microsoft (ask the person for an address instead of stopping at `no_email`).
2. Connect the `provider_registry` table so owners, scopes and feature flags are managed in the app.
3. Send a notice mail when a provider is unlinked.
4. A sender on the company's own domain with SPF, DKIM and DMARC, plus a bounce webhook.
5. Test the DNS check against a real domain.
6. The other 15 providers (Apple and X are featured in the brief).
7. Passkey or security-key protection for administrators, monitoring and alerts, account deletion, provider revocation, privacy and support pages.
8. Remove the old demo login code (`src/lib/client-auth`, `src/app/auth`) once the dashboard stops importing it.
9. Rotate every secret that was pasted into chat during development.

---

## 8. Where to find things

| Topic | Location |
|---|---|
| Full manual with every screen, route and table | `HANDBOOK.md` |
| Plain-English list of the 49 tasks | `WebMasterStudio_PDF_Coverage.docx` (Downloads folder) |
| Hand-offs between agents | `HANDOFF_AUTH.md` |
| Security review, QA results, runbook, provider register | `docs/` |
| Auth services | `src/server/auth/` (codes, passwords, sessions, companies, recovery) |
| Provider sign-in | `src/server/oauth/` (engine, config, four adapters) |
| Mail | `src/server/mail/` (queue, templates) |
| Database | `src/server/db/` (connection, migrations) |
| API routes | `src/app/api/` |
| Screens | `src/app/`, `src/components/` |
| Deployment scripts | `deploy/` |
