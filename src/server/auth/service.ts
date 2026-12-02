import type {
  EmailMode,
  EmailResendResponse,
  EmailStartResponse,
  EmailVerifyResponse,
  RecoveryRequestResponse,
  RecoveryResetResponse,
  SessionUser,
  SignInResponse,
  SignupCompleteResponse,
} from "@/lib/auth-client/contract";
import { isConsumerMailbox } from "../../lib/consumer-domains";
import { appUrl, ENROLLMENT_TTL_MS, LIMITS, PROOF_TTL_MS, RESET_TTL_MS } from "../config";
import { all, newId, now, one, run, tx } from "../db";
import { flushOutbox, queueMail } from "../mail/outbox";
import { accountExistsMail, passwordChangedMail, passwordResetMail, providerOnlyRecoveryMail, verifyCodeMail } from "../mail/templates";
import { invalidateChallenges, issueCode, verifyCode, type Purpose } from "./codes";
import { activateWorkMembership, companyStateFor } from "./company";
import { classifyDomain } from "./domains";
import { maskEmail, parseEmail } from "./email-address";
import { maybeActivateFirstAdminForEmail } from "./orgs";
import { burnPasswordCheck, checkNewPassword, hashPassword, verifyPassword } from "./password";
import { audit, ipHash, randomToken, rateLimit, safeEqualHex, sha256 } from "./security";
import { createSession, revokeUserSessions } from "./session";

/**
 * The sign-up, sign-in and recovery journeys (AUTH-01/05, MAIL-01/02/03/05, BIZ-03/04).
 *
 * Rules that shape this file:
 *  - Public email endpoints are NEUTRAL: an address that already has an account gets the same
 *    response shape as a new one. For an existing account the "code" is never emailed (an
 *    "you already have an account" notice is sent instead) and the enrollment is blocked, so
 *    it behaves like any wrong code and can never complete a signup.
 *  - No password is stored until the mailbox is proven. The password is accepted only with the
 *    one-time proof issued by a successful code, so an abandoned signup leaves nothing usable.
 *  - Codes are bound to purpose + exact address; reset links are a separate token type.
 */

type Enrollment = {
  id: string;
  address: string;
  address_key: string;
  domain_key: string;
  mode: EmailMode;
  org_id: string | null;
  status: "pending" | "verified" | "completed" | "abandoned" | "blocked";
  verified_at: number | null;
  proof_hash: string | null;
  proof_expires_at: number | null;
  expires_at: number;
};

const loadEnrollment = (id: string): Enrollment | undefined =>
  typeof id === "string" && id.length <= 64
    ? one<Enrollment>(
        `SELECT id, address, address_key, domain_key, mode, org_id, status, verified_at, proof_hash, proof_expires_at, expires_at
           FROM enrollments WHERE id = ?`,
        id,
      )
    : undefined;

const purposeFor = (mode: EmailMode): Purpose => (mode === "business" ? "work_signup" : "personal_signup");

type Ctx = { ip: string; userAgent?: string | null };

/* ------------------------------------------------------------------ */
/* Email verification journey                                          */
/* ------------------------------------------------------------------ */

export async function startEmailJourney(input: { email: string; mode: EmailMode; strictMode?: boolean } & Ctx): Promise<EmailStartResponse> {
  const parsed = parseEmail(input.email);
  if (!parsed) return { ok: false, code: "bad_request", message: "Enter a valid email address." };
  const mode: EmailMode = input.mode === "business" ? "business" : "personal";

  if (mode === "business") {
    const kind = classifyDomain(parsed.domain);
    if (kind !== "company_candidate") {
      return {
        ok: false,
        code: "consumer_domain",
        message: "This looks like a personal mailbox. Use Personal email, or enter your separate work address.",
      };
    }
  }

  // Personal mode is for personal mailboxes. An address on a registered company's domain belongs in Business mode
  // (an unregistered custom domain is still fine here). Only the sign-up screen asks for this check.
  if (mode === "personal" && input.strictMode) {
    const company = one<{ name: string }>(
      `SELECT o.name FROM organization_domains d JOIN organizations o ON o.id = d.org_id
        WHERE d.domain_key = ? AND d.status = 'verified' AND o.status = 'active' LIMIT 1`,
      parsed.domain,
    );
    if (company) {
      return {
        ok: false,
        code: "company_domain",
        message: `${parsed.domain} is a company address (${company.name}). Choose Business email to use it.`,
      };
    }
  }

  const taken = one<{ id: string }>("SELECT id FROM user_emails WHERE address_key = ? AND status = 'active'", parsed.key);
  const wantStatus = taken ? "blocked" : "pending";
  const t = now();

  let enrollmentId: string;
  try {
    enrollmentId = tx(() => {
      // An unfinished attempt that has timed out must not keep the address "taken" (the unique index counts it).
      run(
        "UPDATE enrollments SET status = 'abandoned' WHERE address_key = ? AND mode = ? AND status IN ('pending','verified') AND expires_at <= ?",
        parsed.key,
        mode,
        t,
      );
      const open = one<{ id: string; status: string }>(
        `SELECT id, status FROM enrollments
          WHERE address_key = ? AND mode = ? AND status IN ('pending','verified','blocked') AND expires_at > ?
          ORDER BY created_at DESC LIMIT 1`,
        parsed.key,
        mode,
        t,
      );
      if (open && open.status === wantStatus) {
        run("UPDATE enrollments SET expires_at = ?, address = ? WHERE id = ?", t + ENROLLMENT_TTL_MS, parsed.address, open.id);
        return open.id;
      }
      if (open) run("UPDATE enrollments SET status = 'abandoned' WHERE id = ?", open.id);
      const id = newId();
      run(
        `INSERT INTO enrollments (id, address, address_key, domain_key, mode, status, created_at, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        id, parsed.address, parsed.key, parsed.domain, mode, wantStatus, t, t + ENROLLMENT_TTL_MS,
      );
      return id;
    });
  } catch {
    return { ok: false, code: "unavailable" };
  }

  const issued = issueCode({
    purpose: purposeFor(mode),
    subject: { enrollmentId },
    addressKey: parsed.key,
    source: ipHash(input.ip),
  });
  if (!issued.ok) {
    if (issued.code === "too_soon") {
      // Pressed again before the delay ended: keep the same journey, send nothing new.
      return { ok: true, enrollmentId, maskedEmail: maskEmail(parsed.address), resendAfterSeconds: issued.retryAfterSeconds, next: "code" };
    }
    return { ok: false, code: "rate_limited", retryAfterSeconds: issued.retryAfterSeconds };
  }

  await sendJourneyMail({ taken: Boolean(taken), mode, address: parsed.address, code: issued.code, challengeId: issued.challengeId });
  audit("email_challenge_issued", { ref: enrollmentId, ip: input.ip, meta: { purpose: purposeFor(mode), mode } });
  return { ok: true, enrollmentId, maskedEmail: maskEmail(parsed.address), resendAfterSeconds: issued.resendAfterSeconds, next: "code" };
}

async function sendJourneyMail(a: { taken: boolean; mode: EmailMode; address: string; code: string; challengeId: string }): Promise<void> {
  const mail = a.taken ? accountExistsMail(a.address) : verifyCodeMail(a.code, a.mode === "business" ? "work" : "personal", a.address);
  queueMail({
    kind: a.taken ? "account_exists" : "verify_code",
    to: a.address,
    ...mail,
    dedupeKey: `${a.taken ? "exists" : "code"}:${a.challengeId}`,
  });
  await flushOutbox().catch(() => undefined);
}

export function verifyEmailJourney(input: { enrollmentId: string; code: string } & Ctx): EmailVerifyResponse {
  const e = loadEnrollment(input.enrollmentId);
  if (!e) return { ok: false, code: "not_found" };
  if (e.expires_at <= now() || e.status === "completed" || e.status === "abandoned") return { ok: false, code: "expired" };
  if (!/^\d{4,10}$/.test(input.code.replace(/\s+/g, ""))) return { ok: false, code: "incorrect" };

  const result = verifyCode({
    purpose: purposeFor(e.mode),
    subject: { enrollmentId: e.id },
    addressKey: e.address_key,
    code: input.code,
    source: ipHash(input.ip),
  });
  if (!result.ok) {
    audit("email_verify_failed", { ref: e.id, ip: input.ip, meta: { reason: result.code } });
    return { ok: false, code: result.code, attemptsLeft: result.attemptsLeft, retryAfterSeconds: result.retryAfterSeconds };
  }
  // A blocked (already-registered) enrollment can never succeed, even on a lucky guess.
  if (e.status === "blocked") return { ok: false, code: "incorrect" };

  const proof = randomToken(32);
  const updated = run(
    `UPDATE enrollments SET status = 'verified', verified_at = ?, proof_hash = ?, proof_expires_at = ?
      WHERE id = ? AND status IN ('pending','verified')`,
    now(), sha256(proof), now() + PROOF_TTL_MS, e.id,
  );
  if (updated !== 1) return { ok: false, code: "expired" };

  audit("email_verified", { ref: e.id, ip: input.ip, meta: { mode: e.mode } });
  return {
    ok: true,
    proof,
    verifiedAs: e.mode === "business" ? "work_email" : "email",
    ...(e.mode === "business" ? { company: companyStateFor(e.domain_key, e.address_key) } : {}),
  };
}

export async function resendEmailJourney(input: { enrollmentId: string } & Ctx): Promise<EmailResendResponse> {
  const e = loadEnrollment(input.enrollmentId);
  if (!e) return { ok: false, code: "not_found" };
  if (e.expires_at <= now() || e.status === "completed" || e.status === "abandoned") return { ok: false, code: "expired" };

  const issued = issueCode({ purpose: purposeFor(e.mode), subject: { enrollmentId: e.id }, addressKey: e.address_key, source: ipHash(input.ip) });
  if (!issued.ok) return { ok: false, code: issued.code, retryAfterSeconds: issued.retryAfterSeconds };
  await sendJourneyMail({ taken: e.status === "blocked", mode: e.mode, address: e.address, code: issued.code, challengeId: issued.challengeId });
  audit("email_challenge_resent", { ref: e.id, ip: input.ip });
  return { ok: true, resendAfterSeconds: issued.resendAfterSeconds };
}

/** Typo fix: the old journey ends, every open code for it is invalidated, a new one starts for the new address. */
export async function changeJourneyAddress(input: { enrollmentId: string; email: string } & Ctx): Promise<EmailStartResponse> {
  const e = loadEnrollment(input.enrollmentId);
  if (!e) return { ok: false, code: "not_found" };
  tx(() => {
    invalidateChallenges({ enrollmentId: e.id });
    run("UPDATE enrollments SET status = 'abandoned', proof_hash = NULL WHERE id = ? AND status IN ('pending','verified','blocked')", e.id);
  });
  return startEmailJourney({ email: input.email, mode: e.mode, ip: input.ip, userAgent: input.userAgent });
}

/* ------------------------------------------------------------------ */
/* Finish sign-up with a password (AUTH-05)                            */
/* ------------------------------------------------------------------ */

export async function completeSignup(
  input: { enrollmentId: string; proof: string; password: string; remember: boolean; displayName?: string } & Ctx,
): Promise<SignupCompleteResponse> {
  const e = loadEnrollment(input.enrollmentId);
  if (!e || e.status !== "verified" || !e.proof_hash || typeof input.proof !== "string") return { ok: false, code: "bad_request" };
  if (!safeEqualHex(sha256(input.proof), e.proof_hash)) return { ok: false, code: "bad_request" };
  if ((e.proof_expires_at ?? 0) <= now()) return { ok: false, code: "proof_expired" };

  const check = await checkNewPassword(input.password ?? "");
  if (!check.ok) return { ok: false, code: "weak_password", reason: check.code, message: check.message };
  const passwordHash = await hashPassword(input.password);

  let userId: string;
  try {
    const created = tx(() => {
      // Single use: only one completion can flip verified -> completed.
      if (run("UPDATE enrollments SET status = 'completed', proof_hash = NULL WHERE id = ? AND status = 'verified'", e.id) !== 1) return null;
      if (one("SELECT 1 AS x FROM user_emails WHERE address_key = ? AND status = 'active'", e.address_key)) return null;
      const t = now();
      const id = newId();
      const name = (input.displayName ?? "").trim().slice(0, 80) || e.address.split("@")[0];
      run(
        "INSERT INTO users (id, display_name, password_hash, password_set_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
        id, name, passwordHash, t, t, t,
      );
      const emailId = newId();
      run(
        `INSERT INTO user_emails (id, user_id, address, address_key, domain_key, purpose, verified_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        emailId, id, e.address, e.address_key, e.domain_key, e.mode === "business" ? "work" : "personal", e.verified_at ?? t, t,
      );
      if (e.mode === "business") activateWorkMembership({ userId: id, emailId, domainKey: e.domain_key, emailKey: e.address_key });
      audit("signup_completed", { userId: id, ref: e.id, ip: input.ip, meta: { mode: e.mode } });
      return id;
    });
    if (!created) return { ok: false, code: "bad_request" };
    userId = created;
  } catch {
    return { ok: false, code: "bad_request" };
  }
  // A nominated first administrator who just verified their work mailbox may now qualify (BIZ-01).
  if (e.mode === "business") maybeActivateFirstAdminForEmail(e.address_key);

  await createSession({ userId, method: "password", remember: Boolean(input.remember), ip: input.ip, userAgent: input.userAgent });
  return { ok: true };
}

/* ------------------------------------------------------------------ */
/* Password sign-in                                                    */
/* ------------------------------------------------------------------ */

export async function signInWithPassword(input: { email: string; password: string; remember: boolean; mode?: "personal" | "business" } & Ctx): Promise<SignInResponse> {
  const parsed = parseEmail(input.email);
  const source = ipHash(input.ip);
  const key = parsed?.key ?? "invalid";
  const limited = tx(() => {
    const a = rateLimit(`signin:addr:${key}`, LIMITS.signInPerAddress);
    if (!a.allowed) return a;
    return rateLimit(`signin:src:${source}`, LIMITS.signInPerSource);
  });
  if (!limited.allowed) return { ok: false, code: "rate_limited", retryAfterSeconds: Math.ceil(limited.retryAfterMs / 1000) };

  // The right email in the right tab. An address on a registered company's domain signs in under Business email;
  // a free mailbox (Gmail, Outlook, iCloud...) signs in under Personal email. This only looks at the domain, never at the account.
  if (parsed && input.mode === "personal") {
    const company = one<{ name: string }>(
      `SELECT o.name FROM organization_domains d JOIN organizations o ON o.id = d.org_id
        WHERE d.domain_key = ? AND d.status = 'verified' AND o.status = 'active' LIMIT 1`,
      parsed.domain,
    );
    if (company) {
      return { ok: false, code: "company_domain", message: `${parsed.domain} is a company address (${company.name}). Choose Business email to sign in with it.` };
    }
  }
  if (parsed && input.mode === "business" && isConsumerMailbox(input.email)) {
    return { ok: false, code: "consumer_domain", message: "Business email needs a company address. Gmail, Outlook, iCloud and similar addresses sign in under Personal email." };
  }

  const row = parsed
    ? one<{ user_id: string; password_hash: string | null; status: string }>(
        `SELECT e.user_id, u.password_hash, u.status
           FROM user_emails e JOIN users u ON u.id = e.user_id
          WHERE e.address_key = ? AND e.status = 'active' AND e.is_login = 1 AND e.verified_at IS NOT NULL`,
        parsed.key,
      )
    : undefined;

  // Neutral: same answer and similar timing for "no such account", "no password" and "wrong password".
  if (!row || !row.password_hash || row.status !== "active") {
    await burnPasswordCheck(input.password ?? "");
    audit("signin_failed", { ip: input.ip, meta: { reason: row ? "no_password" : "unknown" } });
    return { ok: false, code: "invalid_credentials" };
  }
  if (!(await verifyPassword(row.password_hash, input.password ?? ""))) {
    audit("signin_failed", { userId: row.user_id, ip: input.ip, meta: { reason: "wrong_password" } });
    return { ok: false, code: "invalid_credentials" };
  }
  // New session id at every sign-in (rotation); older sessions stay until they expire or are revoked.
  await createSession({ userId: row.user_id, method: "password", remember: Boolean(input.remember), ip: input.ip, userAgent: input.userAgent });
  audit("signin_ok", { userId: row.user_id, ip: input.ip, meta: { method: "password" } });
  return { ok: true };
}

/* ------------------------------------------------------------------ */
/* Password recovery (MAIL-05)                                         */
/* ------------------------------------------------------------------ */

export async function requestRecovery(input: { email: string } & Ctx): Promise<RecoveryRequestResponse> {
  const parsed = parseEmail(input.email);
  const source = ipHash(input.ip);
  const limited = tx(() => {
    const a = rateLimit(`recovery:addr:${parsed?.key ?? "invalid"}`, LIMITS.recoveryPerAddress);
    if (!a.allowed) return a;
    return rateLimit(`recovery:src:${source}`, LIMITS.recoveryPerSource);
  });
  if (!limited.allowed) return { ok: false, code: "rate_limited", retryAfterSeconds: Math.ceil(limited.retryAfterMs / 1000) };
  if (!parsed) return { ok: true };

  const row = one<{ user_id: string; address: string; password_hash: string | null }>(
    `SELECT e.user_id, e.address, u.password_hash
       FROM user_emails e JOIN users u ON u.id = e.user_id
      WHERE e.address_key = ? AND e.status = 'active' AND e.is_recovery = 1 AND e.verified_at IS NOT NULL AND u.status = 'active'`,
    parsed.key,
  );
  // Same public answer for known and unknown addresses; only the inbox owner learns anything.
  if (!row) return { ok: true };

  if (!row.password_hash) {
    // Provider-only account: no reset link. Private instructions to use the linked provider instead.
    queueMail({
      kind: "password_reset",
      to: row.address,
      ...providerOnlyRecoveryMail(row.address),
      dedupeKey: `recovery-provider:${row.user_id}:${Math.floor(now() / 60_000)}`,
    });
  } else {
    const token = randomToken(32);
    const id = newId();
    tx(() => {
      run("UPDATE password_resets SET consumed_at = ? WHERE user_id = ? AND consumed_at IS NULL", now(), row.user_id);
      run(
        "INSERT INTO password_resets (id, user_id, address_key, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?)",
        id, row.user_id, parsed.key, sha256(token), now() + RESET_TTL_MS, now(),
      );
    });
    queueMail({
      kind: "password_reset",
      to: row.address,
      ...passwordResetMail(`${appUrl()}/reset-password?token=${token}`, row.address),
      dedupeKey: `reset:${id}`,
    });
  }
  // SEC-04: do not wait for the mail server here, otherwise "known address" would take visibly longer
  // than "unknown address". The queue row is already saved; sending happens in the background.
  void flushOutbox().catch(() => undefined);
  audit("recovery_requested", { userId: row.user_id, ip: input.ip });
  return { ok: true };
}

export async function resetPassword(input: { token: string; password: string } & Ctx): Promise<RecoveryResetResponse> {
  // SEC-05: limit guessing of reset tokens per source.
  const throttle = tx(() => rateLimit(`reset:src:${ipHash(input.ip)}`, { limit: 30, windowMs: 60 * 60_000 }));
  if (!throttle.allowed) return { ok: false, code: "rate_limited", retryAfterSeconds: Math.ceil(throttle.retryAfterMs / 1000) };
  if (typeof input.token !== "string" || input.token.length < 20 || input.token.length > 200) return { ok: false, code: "invalid_token" };
  const row = one<{ id: string; user_id: string; address_key: string; expires_at: number; consumed_at: number | null }>(
    "SELECT id, user_id, address_key, expires_at, consumed_at FROM password_resets WHERE token_hash = ?",
    sha256(input.token),
  );
  if (!row || row.consumed_at || row.expires_at <= now()) return { ok: false, code: "invalid_token" };

  const check = await checkNewPassword(input.password ?? "");
  if (!check.ok) return { ok: false, code: "weak_password", reason: check.code, message: check.message };
  const passwordHash = await hashPassword(input.password);

  const done = tx(() => {
    // Single use.
    if (run("UPDATE password_resets SET consumed_at = ? WHERE id = ? AND consumed_at IS NULL", now(), row.id) !== 1) return false;
    run("UPDATE password_resets SET consumed_at = ? WHERE user_id = ? AND consumed_at IS NULL", now(), row.user_id);
    run("UPDATE users SET password_hash = ?, password_set_at = ?, updated_at = ? WHERE id = ?", passwordHash, now(), now(), row.user_id);
    // Old sessions end; the person must sign in normally.
    revokeUserSessions(row.user_id);
    audit("password_reset_done", { userId: row.user_id, ip: input.ip });
    return true;
  });
  if (!done) return { ok: false, code: "invalid_token" };

  const owner = one<{ address: string }>("SELECT address FROM user_emails WHERE user_id = ? AND address_key = ? LIMIT 1", row.user_id, row.address_key);
  if (owner) {
    queueMail({ kind: "password_changed", to: owner.address, ...passwordChangedMail(owner.address), dedupeKey: `pwchanged:${row.id}` });
    await flushOutbox().catch(() => undefined);
  }
  return { ok: true };
}

/* ------------------------------------------------------------------ */
/* Session user                                                        */
/* ------------------------------------------------------------------ */

export function loadSessionUser(userId: string): SessionUser | null {
  const user = one<{ id: string; display_name: string | null; password_hash: string | null }>(
    "SELECT id, display_name, password_hash FROM users WHERE id = ? AND status = 'active'",
    userId,
  );
  if (!user) return null;
  const emails = all<{ id: string; address: string; purpose: "personal" | "work"; verified_at: number | null; is_login: number; is_recovery: number }>(
    "SELECT id, address, purpose, verified_at, is_login, is_recovery FROM user_emails WHERE user_id = ? AND status = 'active' ORDER BY created_at",
    userId,
  );
  const identities = all<{ id: string; provider: string; linked_at: number; display_hint: string | null }>(
    "SELECT id, provider, linked_at, display_hint FROM identities WHERE user_id = ? ORDER BY linked_at",
    userId,
  );
  const memberships = all<{ org_id: string; name: string; role: "admin" | "member"; status: "pending" | "active" | "suspended" | "removed" }>(
    `SELECT m.org_id, o.name, m.role, m.status FROM memberships m JOIN organizations o ON o.id = m.org_id
      WHERE m.user_id = ? AND m.status <> 'removed' ORDER BY m.created_at`,
    userId,
  );
  return {
    id: user.id,
    displayName: user.display_name,
    hasPassword: Boolean(user.password_hash),
    emails: emails.map((e) => ({
      id: e.id,
      address: e.address,
      purpose: e.purpose,
      verifiedAt: e.verified_at,
      isLogin: e.is_login === 1,
      isRecovery: e.is_recovery === 1,
    })),
    identities: identities.map((i) => ({ id: i.id, provider: i.provider, linkedAt: i.linked_at, displayHint: i.display_hint })),
    memberships: memberships.map((m) => ({ orgId: m.org_id, orgName: m.name, role: m.role, status: m.status })),
  };
}
