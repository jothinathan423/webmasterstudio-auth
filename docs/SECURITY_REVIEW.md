# Security Review — Auth Backend (`src/server/**`, `src/app/api/**`)

Scope: `src/server/**`, `src/app/api/**` reviewed against `WebMasterStudio_Authentication_Brief_EN.pdf` (FED-02, OPS-01, OPS-02, OPS-03, MAIL-01, MAIL-05) and OWASP ASVS / Cheat Sheets.  
Review date: 2026-12-01 (read-only review; no server files modified).

---

## Summary of Findings

| ID | Severity | Title | Location |
|---|---|---|---|
| SEC-01 | **High** | `X-Forwarded-For` trusted unconditionally (rate-limit bypass & IP-hash spoofing) | `src/server/http.ts:13-16` |
| SEC-02 | **Resolved** | Business-mode `POST /api/auth/signup/complete` previously returned `503` (now passing in Case 06) | `src/server/auth/service.ts:210-253` |
| SEC-03 | **Medium** | `POST /api/auth/signout` bypasses `assertSameOrigin(req)` | `src/app/api/auth/signout/route.ts:6-12` |
| SEC-04 | **Low** | Timing side-channel on `POST /api/auth/recovery/request` (`await flushOutbox()`) | `src/server/auth/service.ts:317-346` |
| SEC-05 | **Low** | `POST /api/auth/recovery/reset` has no rate limit | `src/server/auth/service.ts:349-379` |
| SEC-06 | **Low** | `invitationMail` subject interpolates `orgName` without CR/LF stripping | `src/server/mail/templates.ts:87` |
| SEC-07 | **Info** | `returnTo` open-redirect validation & OAuth state checks (PLANNED) | `src/server/db/migrations.ts:251-264` |

---

## Detailed Findings & Reproductions

### SEC-01 (High): Unconditional trust of `X-Forwarded-For` allows rate-limit bypass
- **File:** `src/server/http.ts:13-16`
- **Issue:** `clientIp(req)` reads the first IP from `req.headers.get("x-forwarded-for")` regardless of whether the request came through a trusted reverse proxy. Any client can rotate `X-Forwarded-For` on every request to bypass `sendPerSource`, `verifyPerSource`, `signInPerSource`, `recoveryPerSource`, and `reauth` limits, and spoof `ip_hash` in `audit_events` and `sessions`.
- **Reproduction (Node):**
  ```js
  for (let i = 0; i < 25; i++) {
    const res = await fetch("http://localhost:3000/api/auth/signin", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: "http://localhost:3000",
        "X-Forwarded-For": `198.51.100.${i + 1}`,
      },
      body: JSON.stringify({ email: `target+${i}@example.com`, password: "wrong password 123", remember: false }),
    });
    // Never hits 429 signInPerSource (limit 40/15m) or sendPerSource (20/h) across targets
    console.log(i, res.status);
  }
  ```
- **Suggested Fix:** Only read `X-Forwarded-For` / `x-real-ip` when `TRUST_PROXY=1` (and behind a proxy configured to strip/overwrite client-supplied `X-Forwarded-For`, taking the rightmost untrusted hop). Otherwise fall back to the socket peer address or `"127.0.0.1"`.

---

### SEC-02 (High): Business-mode `POST /api/auth/signup/complete` returns `503 unavailable`
- **File:** `src/server/auth/service.ts:210-253`
- **Issue:** Completing signup after verifying a valid work email (`mode: "business"`, e.g. `acme-corp.example`) deterministically returns HTTP `503 {"ok":false,"code":"unavailable"}` from `publicPost` (`src/server/auth/route.ts:45-48`), indicating an uncaught exception in `completeSignup`. Personal-mode `signup/complete` succeeds.
- **Reproduction (Node):**
  ```js
  const h = { "Content-Type": "application/json", Origin: "http://localhost:3000" };
  const email = `biz.${Date.now()}@acme-corp.example`;
  const s = await fetch("http://localhost:3000/api/auth/email/start", {
    method: "POST", headers: h, body: JSON.stringify({ email, mode: "business" }),
  }).then((r) => r.json());
  const out = await fetch("http://localhost:3000/api/dev/outbox").then((r) => r.json());
  const code = out.messages.find((m) => m.to === email).text.match(/\b(\d{6})\b/)[1];
  const v = await fetch("http://localhost:3000/api/auth/email/verify", {
    method: "POST", headers: h, body: JSON.stringify({ enrollmentId: s.enrollmentId, code }),
  }).then((r) => r.json());
  const c = await fetch("http://localhost:3000/api/auth/signup/complete", {
    method: "POST", headers: h,
    body: JSON.stringify({ enrollmentId: s.enrollmentId, proof: v.proof, password: "correct horse battery staple 123", remember: false }),
  });
  console.log(c.status, await c.text()); // 503 {"ok":false,"code":"unavailable"}
  ```
- **Suggested Fix:** Inspect the server console error logged by `route.ts:46` (`[auth] unexpected error`) for business-mode `completeSignup` and resolve the uncaught exception.

---

### SEC-03 (Medium): `POST /api/auth/signout` does not call `assertSameOrigin(req)`
- **File:** `src/app/api/auth/signout/route.ts:6-12`
- **Issue:** Unlike `publicPost` and `sessionPost` in `src/server/auth/route.ts`, `signout/route.ts` does not call `assertSameOrigin(req)`. While `csrfValid(session, req)` blocks cross-site sign-out when a valid session exists, non-JSON or foreign-Origin requests bypass the uniform Content-Type / Origin / Sec-Fetch-Site defense-in-depth layer.
- **Reproduction (Node):**
  ```js
  const res = await fetch("http://localhost:3000/api/auth/signout", {
    method: "POST",
    headers: { "Content-Type": "text/plain", Origin: "https://evil.example" },
    body: "x",
  });
  console.log(res.status); // 200 instead of 415/403
  ```
- **Suggested Fix:** Call `const blocked = assertSameOrigin(req); if (blocked) return blocked;` at the top of `POST` in `src/app/api/auth/signout/route.ts`.

---

### SEC-04 (Low): Timing side-channel on `POST /api/auth/recovery/request`
- **File:** `src/server/auth/service.ts:317-346`
- **Issue:** For an unknown address (`!row`), `requestRecovery` returns `{ ok: true }` immediately. For a known address, it runs `tx()` and `await flushOutbox()` before returning. In production with SMTP enabled, the SMTP round-trip creates a measurable latency difference that can reveal whether an email is registered.
- **Reproduction (Node):**
  ```js
  const h = { "Content-Type": "application/json", Origin: "http://localhost:3000" };
  for (const email of ["known@example.com", `unknown.${Date.now()}@example.com`]) {
    const t0 = performance.now();
    await fetch("http://localhost:3000/api/auth/recovery/request", {
      method: "POST", headers: h, body: JSON.stringify({ email }),
    });
    console.log(email, Math.round(performance.now() - t0), "ms");
  }
  ```
- **Suggested Fix:** Trigger `flushOutbox().catch(() => undefined)` asynchronously (fire-and-forget) or via a background worker so the HTTP response does not await SMTP delivery.

---

### SEC-05 (Low): `POST /api/auth/recovery/reset` has no rate limit
- **File:** `src/server/auth/service.ts:349-379`
- **Issue:** `resetPassword` does not enforce `rateLimit()` per IP or token prefix, unlike `signInWithPassword` and `requestRecovery`.
- **Reproduction (Node):**
  ```js
  const h = { "Content-Type": "application/json", Origin: "http://localhost:3000" };
  for (let i = 0; i < 20; i++) {
    const r = await fetch("http://localhost:3000/api/auth/recovery/reset", {
      method: "POST", headers: h, body: JSON.stringify({ token: "x".repeat(32), password: "correct horse battery staple 123" }),
    });
    if (r.status === 429) throw new Error("rate limited");
  }
  // Completes all 20 without 429
  ```
- **Suggested Fix:** Add a per-source `rateLimit` check at the start of `resetPassword`.

---

### SEC-06 (Low): Email subject in `invitationMail` does not strip CR/LF
- **File:** `src/server/mail/templates.ts:87`
- **Issue:** `invitationMail` builds `subject: \`You are invited to ${orgName} on WebMasterStudio\``. When `/api/orgs/**` goes live, if `orgName` is user-controlled and contains `\r` or `\n`, it could trigger header injection or malformed headers in downstream mailers.
- **Reproduction (Node):**
  ```js
  // Conceptual once /api/orgs/** is live: creating org with name "Acme\r\nBcc: attacker@evil.example"
  ```
- **Suggested Fix:** Sanitize `subject` in `queueMail()` (`src/server/mail/outbox.ts:47`) by stripping `[\r\n]+` and enforce single-line validation on `orgName`.

---

### SEC-07 (Info): `returnTo` & OAuth callback protections (PLANNED)
- **File:** `src/server/db/migrations.ts:251-264`
- **Note:** OAuth routes (`/api/auth/oauth/*`) are currently `PLANNED`. When implemented, ensure `returnTo` is strictly validated to allow only relative local paths (`/^\/(?!\/|\\)/`) per FED-02, and enforce one-use `state_hash` + `browser_hash` + PKCE `S256` + OIDC `nonce`/signature/issuer/audience checks.

---

## Checks Passed (No Issues Found)
- **SQL Injection:** All database queries use parameterized `?` placeholders (`src/server/db/index.ts`, `service.ts`, `codes.ts`, `company.ts`, `session.ts`, `outbox.ts`).
- **Password Storage & Screening (AUTH-06):** Argon2id (`@node-rs/argon2`), >=15-char minimum, NFKC normalization, common-list + Pwned Passwords range check, `burnPasswordCheck` on unknown accounts.
- **One-Time Codes & Proofs (MAIL-01):** CSPRNG `crypto.randomInt`, HMAC-SHA256 keyed digests, purpose + address + enrollment binding, `BEGIN IMMEDIATE` serialization preventing parallel double-consume.
- **Session Controls (OPS-01):** `sha256(token)` stored in DB, `HttpOnly`, `SameSite=Lax`, `Secure` in prod (`__Host-wms_session`), idle + absolute expiry, rotation on sign-in, revocation on sign-out and password reset, `x-csrf-token` validation on `sessionPost`.
- **Audit Redaction (OPS-03):** `audit()` redacts sensitive keys and stores truncated HMAC `ip_hash`.
