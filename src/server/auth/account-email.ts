import type { CompanyState } from "@/lib/auth-client/contract";
import { ENROLLMENT_TTL_MS } from "../config";
import { newId, now, one, run, tx } from "../db";
import { flushOutbox, queueMail } from "../mail/outbox";
import { accountExistsMail, addressChangeNoticeMail, verifyCodeMail } from "../mail/templates";
import { issueCode, verifyCode, type Purpose } from "./codes";
import { activateWorkMembership } from "./company";
import { classifyDomain } from "./domains";
import { maskEmail, parseEmail } from "./email-address";
import { maybeActivateFirstAdminForEmail, recheckUserMemberships } from "./orgs";
import { audit, ipHash } from "./security";

/**
 * MAIL-06 (change a verified address safely) and BIZ-04 (verify an individual work mailbox).
 *  - needs RECENT authentication (enforced by the route)
 *  - the new address is verified with a code BEFORE anything changes
 *  - abandoning the change keeps the old recovery route exactly as it was
 *  - the previous address is notified; memberships that depended on a replaced or removed
 *    work mailbox are suspended until a verified replacement is eligible (BIZ policy)
 */

type Change = {
  id: string;
  user_id: string;
  kind: "change" | "add_work";
  new_address: string;
  new_key: string;
  domain_key: string;
  replace_email_id: string | null;
  blocked: number;
  status: string;
  expires_at: number;
};

const purposeOf = (kind: Change["kind"]): Purpose => (kind === "change" ? "address_change" : "work_verify");

export type StartResult =
  | { ok: true; changeId: string; maskedEmail: string; resendAfterSeconds: number }
  | { ok: false; code: "bad_request" | "rate_limited" | "consumer_domain" | "not_found"; message?: string; retryAfterSeconds?: number };

export async function startAddressChange(args: {
  userId: string;
  email: string;
  kind: "change" | "add_work";
  replaceEmailId?: string;
  ip: string;
}): Promise<StartResult> {
  const parsed = parseEmail(args.email);
  if (!parsed) return { ok: false, code: "bad_request", message: "Enter a valid email address." };
  if (args.kind === "add_work" && classifyDomain(parsed.domain) !== "company_candidate") {
    return { ok: false, code: "consumer_domain", message: "Use your separate work address, not a free mailbox or Apple relay." };
  }

  let replaceId: string | null = null;
  if (args.kind === "change") {
    const old = args.replaceEmailId
      ? one<{ id: string }>("SELECT id FROM user_emails WHERE id = ? AND user_id = ? AND status = 'active'", args.replaceEmailId, args.userId)
      : one<{ id: string }>("SELECT id FROM user_emails WHERE user_id = ? AND status = 'active' AND is_login = 1 ORDER BY created_at LIMIT 1", args.userId);
    if (!old) return { ok: false, code: "not_found" };
    replaceId = old.id;
  }

  const taken = one<{ user_id: string }>("SELECT user_id FROM user_emails WHERE address_key = ? AND status = 'active'", parsed.key);
  // Your own address, or one that belongs to someone else: neutral. Nothing is revealed and nothing can complete.
  const blocked = taken ? 1 : 0;

  const t = now();
  const changeId = newId();
  tx(() => {
    run("UPDATE email_changes SET status = 'abandoned' WHERE user_id = ? AND kind = ? AND status = 'pending'", args.userId, args.kind);
    run(
      `INSERT INTO email_changes (id, user_id, kind, new_address, new_key, domain_key, replace_email_id, blocked, created_at, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      changeId, args.userId, args.kind, parsed.address, parsed.key, parsed.domain, replaceId, blocked, t, t + ENROLLMENT_TTL_MS,
    );
  });

  const issued = issueCode({ purpose: purposeOf(args.kind), subject: { userId: args.userId }, addressKey: parsed.key, source: ipHash(args.ip) });
  if (!issued.ok) {
    // Pressed again before the resend delay ended: keep going with the code already sent to this address
    // (a code is bound to the person, purpose and address, not to this attempt), send nothing new.
    if (issued.code === "too_soon") {
      return { ok: true, changeId, maskedEmail: maskEmail(parsed.address), resendAfterSeconds: issued.retryAfterSeconds };
    }
    return { ok: false, code: "rate_limited", retryAfterSeconds: issued.retryAfterSeconds };
  }

  const mail = blocked ? accountExistsMail(parsed.address) : verifyCodeMail(issued.code, args.kind === "add_work" ? "work" : "personal", parsed.address);
  queueMail({ kind: blocked ? "account_exists" : "address_change_code", to: parsed.address, ...mail, dedupeKey: `change:${issued.challengeId}` });
  await flushOutbox().catch(() => undefined);
  audit("address_change_started", { userId: args.userId, ref: changeId, ip: args.ip, meta: { kind: args.kind } });
  return { ok: true, changeId, maskedEmail: maskEmail(parsed.address), resendAfterSeconds: issued.resendAfterSeconds };
}

export type ConfirmResult =
  | { ok: true; company?: CompanyState }
  | { ok: false; code: "incorrect" | "expired" | "superseded" | "locked" | "rate_limited" | "not_found"; retryAfterSeconds?: number; attemptsLeft?: number };

export async function confirmAddressChange(args: { userId: string; changeId: string; code: string; ip: string }): Promise<ConfirmResult> {
  const c = one<Change>(
    "SELECT id, user_id, kind, new_address, new_key, domain_key, replace_email_id, blocked, status, expires_at FROM email_changes WHERE id = ? AND user_id = ?",
    typeof args.changeId === "string" ? args.changeId.slice(0, 64) : "",
    args.userId,
  );
  if (!c || c.status === "abandoned") return { ok: false, code: "not_found" };
  if (c.status === "done" || c.expires_at <= now()) return { ok: false, code: "expired" };

  const result = verifyCode({ purpose: purposeOf(c.kind), subject: { userId: args.userId }, addressKey: c.new_key, code: args.code, source: ipHash(args.ip) });
  if (!result.ok) return { ok: false, code: result.code, attemptsLeft: result.attemptsLeft, retryAfterSeconds: result.retryAfterSeconds };
  if (c.blocked) return { ok: false, code: "incorrect" };

  const t = now();
  let oldAddress: string | null = null;
  let company: CompanyState | undefined;
  try {
    tx(() => {
      if (run("UPDATE email_changes SET status = 'done' WHERE id = ? AND status = 'pending'", c.id) !== 1) throw new Error("already_done");
      const newId_ = newId();
      if (c.kind === "change") {
        const old = one<{ id: string; address: string; purpose: "personal" | "work"; is_login: number; is_recovery: number }>(
          "SELECT id, address, purpose, is_login, is_recovery FROM user_emails WHERE id = ? AND user_id = ? AND status = 'active'",
          c.replace_email_id ?? "",
          args.userId,
        );
        if (!old) throw new Error("gone");
        oldAddress = old.address;
        run("UPDATE user_emails SET status = 'removed' WHERE id = ?", old.id);
        run(
          `INSERT INTO user_emails (id, user_id, address, address_key, domain_key, purpose, verified_at, is_login, is_recovery, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          newId_, args.userId, c.new_address, c.new_key, c.domain_key, old.purpose, t, old.is_login, old.is_recovery, t,
        );
        // Memberships that rested on the old work mailbox follow the new one, and stay active only if still eligible.
        run("UPDATE memberships SET work_email_id = ?, updated_at = ? WHERE work_email_id = ?", newId_, t, old.id);
      } else {
        run(
          `INSERT INTO user_emails (id, user_id, address, address_key, domain_key, purpose, verified_at, is_login, is_recovery, created_at)
           VALUES (?, ?, ?, ?, ?, 'work', ?, 1, 0, ?)`,
          newId_, args.userId, c.new_address, c.new_key, c.domain_key, t, t,
        );
        company = activateWorkMembership({ userId: args.userId, emailId: newId_, domainKey: c.domain_key, emailKey: c.new_key });
      }
      audit("address_change_done", { userId: args.userId, ref: c.id, ip: args.ip, meta: { kind: c.kind } });
    });
  } catch {
    return { ok: false, code: "expired" };
  }

  // After the swap: recheck every membership that depended on a work mailbox, and the first-admin rule for the new one.
  recheckUserMemberships(args.userId);
  maybeActivateFirstAdminForEmail(c.new_key);

  if (oldAddress) {
    const notice = addressChangeNoticeMail(oldAddress, c.new_address);
    queueMail({ kind: "address_changed_notice", to: oldAddress, ...notice, dedupeKey: `changed:${c.id}:old` });
    await flushOutbox().catch(() => undefined);
  }
  return { ok: true, ...(company ? { company } : {}) };
}

/** Removing an address: never the last way to sign in; dependent memberships go through the business policy. */
export function removeEmail(userId: string, emailId: string): { ok: boolean; code?: "not_found" | "bad_request" } {
  const e = one<{ id: string; is_login: number }>("SELECT id, is_login FROM user_emails WHERE id = ? AND user_id = ? AND status = 'active'", emailId, userId);
  if (!e) return { ok: false, code: "not_found" };
  const ok = tx(() => {
    if (e.is_login === 1) {
      const otherLogin = one<{ n: number }>("SELECT COUNT(*) AS n FROM user_emails WHERE user_id = ? AND status = 'active' AND is_login = 1 AND verified_at IS NOT NULL AND id <> ?", userId, emailId);
      const hasIdentity = one<{ n: number }>("SELECT COUNT(*) AS n FROM identities WHERE user_id = ?", userId);
      if (!otherLogin?.n && !hasIdentity?.n) return false; // would leave no way to sign in
    }
    run("UPDATE user_emails SET status = 'removed' WHERE id = ?", emailId);
    audit("email_removed", { userId, ref: emailId });
    return true;
  });
  if (!ok) return { ok: false, code: "bad_request" };
  recheckUserMemberships(userId);
  return { ok: true };
}
