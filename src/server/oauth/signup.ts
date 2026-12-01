import type { EmailMode, SignupCompleteProviderResponse } from "@/lib/auth-client/contract";
import { newId, now, one, run, tx } from "../db";
import { activateWorkMembership } from "../auth/company";
import { maybeActivateFirstAdminForEmail } from "../auth/orgs";
import { audit, safeEqualHex, sha256 } from "../auth/security";
import { createSession, destroySession } from "../auth/session";

type Enrollment = {
  id: string;
  address: string;
  address_key: string;
  domain_key: string;
  mode: EmailMode;
  status: string;
  verified_at: number | null;
  proof_hash: string | null;
  proof_expires_at: number | null;
  provider_identity_id: string | null;
};

type Pending = { id: string; provider: string; issuer: string; subject: string; email_hint: string | null; display_hint: string | null; expires_at: number };

/**
 * POST /api/auth/signup/complete-provider (FED-03).
 * The person signed in with a provider but had no account. They proved the contact address with the
 * emailed code (that gave `proof`). Only now are the account, the address and the provider identity created together.
 * No password is created: the account signs in with the provider and can add a password later.
 */
export async function completeProviderSignup(
  input: { enrollmentId: string; proof: string; remember: boolean; displayName?: string; ip: string; userAgent: string | null },
): Promise<SignupCompleteProviderResponse> {
  const e = typeof input.enrollmentId === "string" && input.enrollmentId.length <= 64
    ? one<Enrollment>(
        `SELECT id, address, address_key, domain_key, mode, status, verified_at, proof_hash, proof_expires_at, provider_identity_id
           FROM enrollments WHERE id = ?`,
        input.enrollmentId,
      )
    : undefined;
  if (!e || e.status !== "verified" || !e.proof_hash || !e.provider_identity_id || typeof input.proof !== "string") return { ok: false, code: "bad_request" };
  if (!safeEqualHex(sha256(input.proof), e.proof_hash)) return { ok: false, code: "bad_request" };
  if ((e.proof_expires_at ?? 0) <= now()) return { ok: false, code: "proof_expired" };

  let userId: string | null = null;
  try {
    userId = tx(() => {
      const pending = one<Pending>("SELECT * FROM pending_identities WHERE id = ?", e.provider_identity_id);
      if (!pending || pending.expires_at <= now()) return null;
      // Single use: only one completion can flip verified -> completed.
      if (run("UPDATE enrollments SET status = 'completed', proof_hash = NULL WHERE id = ? AND status = 'verified'", e.id) !== 1) return null;
      if (one("SELECT 1 AS x FROM user_emails WHERE address_key = ? AND status = 'active'", e.address_key)) return null;
      if (one("SELECT 1 AS x FROM identities WHERE provider = ? AND issuer = ? AND subject = ?", pending.provider, pending.issuer, pending.subject)) return null;

      const t = now();
      const id = newId();
      const name = (input.displayName ?? "").trim().slice(0, 80) || pending.display_hint?.slice(0, 80) || e.address.split("@")[0];
      run("INSERT INTO users (id, display_name, password_hash, password_set_at, created_at, updated_at) VALUES (?, ?, NULL, NULL, ?, ?)", id, name, t, t);
      const emailId = newId();
      run(
        `INSERT INTO user_emails (id, user_id, address, address_key, domain_key, purpose, verified_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        emailId, id, e.address, e.address_key, e.domain_key, e.mode === "business" ? "work" : "personal", e.verified_at ?? t, t,
      );
      run(
        `INSERT INTO identities (id, user_id, provider, issuer, subject, email_hint, display_hint, linked_at, last_used_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        newId(), id, pending.provider, pending.issuer, pending.subject, pending.email_hint, pending.display_hint, t, t,
      );
      run("DELETE FROM pending_identities WHERE id = ?", pending.id);
      if (e.mode === "business") activateWorkMembership({ userId: id, emailId, domainKey: e.domain_key, emailKey: e.address_key });
      audit("signup_completed", { userId: id, ref: e.id, ip: input.ip, meta: { mode: e.mode, provider: pending.provider } });
      return id;
    });
  } catch {
    return { ok: false, code: "bad_request" };
  }
  if (!userId) return { ok: false, code: "bad_request" };
  if (e.mode === "business") maybeActivateFirstAdminForEmail(e.address_key);

  const provider = one<{ provider: string }>("SELECT provider FROM identities WHERE user_id = ? LIMIT 1", userId)?.provider ?? "provider";
  await destroySession();
  await createSession({ userId, method: provider, remember: Boolean(input.remember), ip: input.ip, userAgent: input.userAgent });
  return { ok: true };
}
