import crypto from "node:crypto";
import { CODE, LIMITS } from "../config";
import { newId, now, one, run, tx } from "../db";
import { hmac, rateLimit, safeEqualHex } from "./security";

/**
 * MAIL-01. One-time codes.
 *  - cryptographically secure generator (crypto.randomInt), 6 digits
 *  - bound to the enrollment/user, the exact address, the purpose and (for work
 *    verification) the organization; a personal code can never complete a work,
 *    reset or different-address flow
 *  - only a keyed digest (HMAC) is stored, never the code
 *  - 10 minutes, 5 attempts, 60-second resend delay
 *  - a resend supersedes the previous code; the newest one can succeed once, even
 *    when two submissions arrive at the same moment (BEGIN IMMEDIATE serializes them)
 *  - rolling send/attempt limits are keyed by address and by source, so repeated
 *    resends cannot reset them
 */

export type Purpose = "personal_signup" | "work_signup" | "work_verify" | "address_change";
export type Subject = { enrollmentId?: string; userId?: string };

const subjectId = (s: Subject): string => (s.enrollmentId ?? s.userId) as string;

const digestOf = (code: string, id: string, purpose: string, addressKey: string, orgId: string | null): string =>
  hmac(`code|${id}|${purpose}|${addressKey}|${orgId ?? ""}|${code}`);

export type IssueResult =
  | { ok: true; challengeId: string; code: string; resendAfterSeconds: number }
  | { ok: false; code: "too_soon" | "rate_limited"; retryAfterSeconds: number };

export function issueCode(args: { purpose: Purpose; subject: Subject; addressKey: string; orgId?: string | null; source: string }): IssueResult {
  return tx<IssueResult>(() => {
    const t = now();
    const sid = subjectId(args.subject);
    const active = one<{ id: string; resend_available_at: number }>(
      `SELECT id, resend_available_at FROM email_challenges
        WHERE COALESCE(enrollment_id, user_id) = ? AND purpose = ? AND address_key = ?
          AND superseded_at IS NULL AND consumed_at IS NULL`,
      sid,
      args.purpose,
      args.addressKey,
    );
    // A resend before the delay ended does nothing (and is not counted against the person).
    if (active && active.resend_available_at > t) {
      return { ok: false, code: "too_soon", retryAfterSeconds: Math.ceil((active.resend_available_at - t) / 1000) };
    }
    const byAddress = rateLimit(`send:addr:${args.addressKey}`, LIMITS.sendPerAddress);
    if (!byAddress.allowed) return { ok: false, code: "rate_limited", retryAfterSeconds: Math.ceil(byAddress.retryAfterMs / 1000) };
    const bySource = rateLimit(`send:src:${args.source}`, LIMITS.sendPerSource);
    if (!bySource.allowed) return { ok: false, code: "rate_limited", retryAfterSeconds: Math.ceil(bySource.retryAfterMs / 1000) };

    if (active) run("UPDATE email_challenges SET superseded_at = ? WHERE id = ?", t, active.id);

    const id = newId();
    const orgId = args.orgId ?? null;
    const code = String(crypto.randomInt(0, 10 ** CODE.length)).padStart(CODE.length, "0");
    run(
      `INSERT INTO email_challenges (id, purpose, enrollment_id, user_id, address_key, org_id, code_digest,
         max_attempts, expires_at, resend_available_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      args.purpose,
      args.subject.enrollmentId ?? null,
      args.subject.enrollmentId ? null : (args.subject.userId ?? null),
      args.addressKey,
      orgId,
      digestOf(code, id, args.purpose, args.addressKey, orgId),
      CODE.maxAttempts,
      t + CODE.ttlMs,
      t + CODE.resendDelayMs,
      t,
    );
    return { ok: true, challengeId: id, code, resendAfterSeconds: Math.round(CODE.resendDelayMs / 1000) };
  });
}

export type VerifyResult =
  | { ok: true; challengeId: string; orgId: string | null }
  | { ok: false; code: "incorrect" | "expired" | "superseded" | "locked" | "rate_limited"; attemptsLeft?: number; retryAfterSeconds?: number };

export function verifyCode(args: { purpose: Purpose; subject: Subject; addressKey: string; code: string; source: string }): VerifyResult {
  return tx<VerifyResult>(() => {
    const t = now();
    const byAddress = rateLimit(`verify:addr:${args.addressKey}`, LIMITS.verifyPerAddress);
    if (!byAddress.allowed) return { ok: false, code: "rate_limited", retryAfterSeconds: Math.ceil(byAddress.retryAfterMs / 1000) };
    const bySource = rateLimit(`verify:src:${args.source}`, LIMITS.verifyPerSource);
    if (!bySource.allowed) return { ok: false, code: "rate_limited", retryAfterSeconds: Math.ceil(bySource.retryAfterMs / 1000) };

    const row = one<{
      id: string;
      purpose: string;
      address_key: string;
      org_id: string | null;
      code_digest: string;
      attempts: number;
      max_attempts: number;
      expires_at: number;
      superseded_at: number | null;
      consumed_at: number | null;
    }>(
      `SELECT id, purpose, address_key, org_id, code_digest, attempts, max_attempts, expires_at, superseded_at, consumed_at
         FROM email_challenges
        WHERE COALESCE(enrollment_id, user_id) = ? AND purpose = ? AND address_key = ?
        ORDER BY created_at DESC LIMIT 1`,
      subjectId(args.subject),
      args.purpose,
      args.addressKey,
    );
    if (!row || row.consumed_at) return { ok: false, code: "incorrect" };
    if (row.superseded_at) return { ok: false, code: "superseded" };
    if (row.expires_at <= t) return { ok: false, code: "expired" };
    if (row.attempts >= row.max_attempts) return { ok: false, code: "locked" };

    run("UPDATE email_challenges SET attempts = attempts + 1 WHERE id = ?", row.id);
    const submitted = digestOf(args.code.replace(/\s+/g, ""), row.id, row.purpose, row.address_key, row.org_id);
    if (!safeEqualHex(submitted, row.code_digest)) {
      return { ok: false, code: "incorrect", attemptsLeft: Math.max(0, row.max_attempts - row.attempts - 1) };
    }
    // Single use: only one submission can flip consumed_at.
    const consumed = run("UPDATE email_challenges SET consumed_at = ? WHERE id = ? AND consumed_at IS NULL AND superseded_at IS NULL", t, row.id);
    if (consumed !== 1) return { ok: false, code: "incorrect" };
    return { ok: true, challengeId: row.id, orgId: row.org_id };
  });
}

/** Changing the address (or abandoning an enrollment) invalidates every open code for it. */
export function invalidateChallenges(subject: Subject): void {
  run(
    "UPDATE email_challenges SET superseded_at = ? WHERE COALESCE(enrollment_id, user_id) = ? AND superseded_at IS NULL AND consumed_at IS NULL",
    now(),
    subjectId(subject),
  );
}
