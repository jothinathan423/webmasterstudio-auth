import { resolveTxt } from "node:dns/promises";
import { domainToASCII } from "node:url";
import crypto from "node:crypto";
import type { OrgDomain, OrgInvitation, OrgMember } from "@/lib/auth-client/contract";
import { appUrl, DOMAIN_CHALLENGE_TTL_MS, INVITATION_TTL_MS, isProd } from "../config";
import { all, newId, now, one, run, tx } from "../db";
import { flushOutbox, queueMail } from "../mail/outbox";
import { invitationMail } from "../mail/templates";
import { upsertMembership } from "./company";
import { classifyDomain } from "./domains";
import { parseEmail } from "./email-address";
import { audit, sha256 } from "./security";

/**
 * Company access (BIZ-01 .. BIZ-06).
 *
 * Rules enforced here, on the SERVER, on every company operation:
 *  - a membership only counts while it is active AND its work mailbox is still active+verified
 *    AND that mailbox's exact domain is still a VERIFIED domain of the organization
 *    (so removing the mailbox, suspending the domain or removing the member cuts access on the
 *    very next request, even inside an already-open session)
 *  - the first administrator needs ALL of: the recorded designation by the onboarding operator,
 *    the nominee's verified work mailbox, and a verified company domain
 *  - only an active administrator (or the designated nominee while the company is still pending)
 *    may manage domains; only an active administrator may manage members and invitations
 */

const isUnique = (e: unknown): boolean => e instanceof Error && /UNIQUE constraint failed/i.test(e.message);

export const normalizeDomain = (raw: string): string | null => {
  const d = domainToASCII(String(raw ?? "").trim().toLowerCase());
  return d && d.length <= 253 && d.includes(".") && /^[a-z0-9.-]+$/.test(d) ? d : null;
};

/* ------------------------------------------------------------------ */
/* Access checks                                                       */
/* ------------------------------------------------------------------ */

type OrgRow = { id: string; name: string; status: "pending" | "active" | "suspended"; nominee_email_key: string | null };
const loadOrg = (orgId: string): OrgRow | undefined =>
  typeof orgId === "string" && orgId.length <= 64
    ? one<OrgRow>("SELECT id, name, status, nominee_email_key FROM organizations WHERE id = ?", orgId)
    : undefined;

/** Is this membership still backed by a live work mailbox on a verified domain of the organization? */
function eligible(m: { org_id: string; work_email_id: string | null }): boolean {
  if (!m.work_email_id) return false;
  const email = one<{ domain_key: string }>(
    "SELECT domain_key FROM user_emails WHERE id = ? AND status = 'active' AND verified_at IS NOT NULL AND purpose = 'work'",
    m.work_email_id,
  );
  if (!email) return false;
  return Boolean(
    one(
      "SELECT 1 AS x FROM organization_domains WHERE org_id = ? AND domain_key = ? AND status = 'verified'",
      m.org_id,
      email.domain_key,
    ),
  );
}

export type OrgAccess = "admin" | "member" | "nominee" | null;

export function orgAccess(userId: string, orgId: string): OrgAccess {
  const org = loadOrg(orgId);
  if (!org) return null;
  const m = one<{ org_id: string; role: "admin" | "member"; status: string; work_email_id: string | null }>(
    "SELECT org_id, role, status, work_email_id FROM memberships WHERE user_id = ? AND org_id = ?",
    userId,
    orgId,
  );
  if (m && m.status === "active" && org.status === "active" && eligible(m)) return m.role;
  if (org.status === "pending" && org.nominee_email_key) {
    const e = one(
      "SELECT 1 AS x FROM user_emails WHERE user_id = ? AND address_key = ? AND status = 'active' AND verified_at IS NOT NULL AND purpose = 'work'",
      userId,
      org.nominee_email_key,
    );
    if (e) return "nominee";
  }
  return null;
}

/** Suspends memberships whose proof (work mailbox or domain) is gone. Active -> suspended. Returns how many changed. */
export function recheckOrgMemberships(orgId: string): number {
  let changed = 0;
  for (const m of all<{ id: string; org_id: string; work_email_id: string | null }>(
    "SELECT id, org_id, work_email_id FROM memberships WHERE org_id = ? AND status = 'active'",
    orgId,
  )) {
    if (!eligible(m)) changed += run("UPDATE memberships SET status = 'suspended', updated_at = ? WHERE id = ?", now(), m.id);
  }
  return changed;
}

/** After a person's work mailbox changed or was removed: re-evaluate everything that depended on it. */
export function recheckUserMemberships(userId: string): number {
  let changed = 0;
  for (const m of all<{ id: string; org_id: string; work_email_id: string | null }>(
    "SELECT id, org_id, work_email_id FROM memberships WHERE user_id = ? AND status = 'active'",
    userId,
  )) {
    if (!eligible(m)) {
      changed += run("UPDATE memberships SET status = 'suspended', updated_at = ? WHERE id = ?", now(), m.id);
      audit("membership_suspended", { userId, ref: m.org_id, meta: { reason: "proof_lost" } });
    }
  }
  return changed;
}

/* ------------------------------------------------------------------ */
/* BIZ-01  onboarding by the operator + first administrator            */
/* ------------------------------------------------------------------ */

export function createOrganization(input: { name: string; domain: string; nomineeEmail: string }):
  | { ok: true; orgId: string; domain: OrgDomain; nomineeEmail: string; orgName: string }
  | { ok: false; code: "bad_request" | "consumer_domain" | "already_exists"; message: string } {
  // Strip control characters and line/paragraph separators (they could break email headers).
  const name = input.name.replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, " ").trim().slice(0, 120);
  const domain = normalizeDomain(input.domain);
  const nominee = parseEmail(input.nomineeEmail);
  if (!name || !domain || !nominee) return { ok: false, code: "bad_request", message: "Name, domain and nominee email are required." };
  if (classifyDomain(domain) !== "company_candidate") return { ok: false, code: "consumer_domain", message: "That domain cannot be a company domain." };
  if (nominee.domain !== domain) return { ok: false, code: "bad_request", message: "The nominee's work address must be on the company domain." };

  // One company per domain: say so clearly instead of creating a second, competing claim.
  const taken = one<{ name: string; status: string }>(
    `SELECT o.name, o.status FROM organization_domains d JOIN organizations o ON o.id = d.org_id
      WHERE d.domain_key = ? AND d.status IN ('pending','verified','review') AND o.status IN ('pending','active') LIMIT 1`,
    domain,
  );
  if (taken) {
    return {
      ok: false,
      code: "already_exists",
      message: `A company already exists for ${domain}: "${taken.name}" (${taken.status}). Open it from the list instead of creating it again.`,
    };
  }

  const t = now();
  const orgId = newId();
  tx(() => {
    run(
      "INSERT INTO organizations (id, name, status, admin_designated_at, nominee_email, nominee_email_key, created_at) VALUES (?, ?, 'pending', ?, ?, ?, ?)",
      orgId, name, t, nominee.address, nominee.key, t,
    );
    run(
      "INSERT INTO organization_domains (id, org_id, domain_key, status, created_at) VALUES (?, ?, ?, 'pending', ?)",
      newId(), orgId, domain, t,
    );
    newChallenge(orgId, domain);
    audit("org_created", { ref: orgId, meta: { domain } });
  });
  const d = listDomains(orgId)[0];
  return { ok: true, orgId, domain: d, nomineeEmail: nominee.address, orgName: name };
}

/** Grants the first administrator role ONLY when designation + work mailbox + verified domain all hold. */
export function maybeActivateFirstAdmin(orgId: string): boolean {
  const org = loadOrg(orgId);
  if (!org || org.status !== "pending" || !org.nominee_email_key) return false;
  const email = one<{ id: string; user_id: string; domain_key: string }>(
    `SELECT id, user_id, domain_key FROM user_emails
      WHERE address_key = ? AND status = 'active' AND verified_at IS NOT NULL AND purpose = 'work'`,
    org.nominee_email_key,
  );
  if (!email) return false;
  const domainOk = one(
    "SELECT 1 AS x FROM organization_domains WHERE org_id = ? AND domain_key = ? AND status = 'verified'",
    orgId,
    email.domain_key,
  );
  if (!domainOk) return false;
  tx(() => {
    upsertMembership(email.user_id, orgId, "admin", "active", email.id, "first_admin");
    run("UPDATE organizations SET status = 'active', first_admin_user_id = ? WHERE id = ? AND status = 'pending'", email.user_id, orgId);
    audit("first_admin_granted", { userId: email.user_id, ref: orgId });
  });
  return true;
}

export function maybeActivateFirstAdminForEmail(emailKey: string): void {
  for (const o of all<{ id: string }>("SELECT id FROM organizations WHERE status = 'pending' AND nominee_email_key = ?", emailKey)) {
    maybeActivateFirstAdmin(o.id);
  }
}

/* ------------------------------------------------------------------ */
/* BIZ-02  domain proof with a DNS TXT record                          */
/* ------------------------------------------------------------------ */

declare global {
  var __wmsDevDns: Map<string, string[]> | undefined;
}

/** DEV/TEST ONLY: lets automated tests publish a TXT record without real DNS. Never used in production. */
export function setDevTxt(name: string, values: string[]): void {
  if (isProd) return;
  const map = (globalThis.__wmsDevDns ??= new Map());
  const key = name.toLowerCase();
  // Real DNS can hold several TXT values at one name, so add instead of replacing.
  map.set(key, [...new Set([...(map.get(key) ?? []), ...values])]);
}

async function lookupTxt(name: string): Promise<string[]> {
  if (!isProd) {
    const fake = globalThis.__wmsDevDns?.get(name.toLowerCase());
    if (fake) return fake;
  }
  try {
    return (await resolveTxt(name)).map((chunks) => chunks.join(""));
  } catch {
    return []; // not published (yet) or DNS error: treated as "not found yet"
  }
}

const recordNameFor = (domain: string) => `_webmasterstudio-verify.${domain}`;

type DomainRow = { id: string; org_id: string; domain_key: string; status: OrgDomain["status"] };

function activeChallenge(orgId: string, domain: string) {
  return one<{ id: string; record_name: string; record_value: string; expires_at: number }>(
    `SELECT id, record_name, record_value, expires_at FROM domain_challenges
      WHERE org_id = ? AND domain_key = ? AND superseded_at IS NULL AND verified_at IS NULL
      ORDER BY created_at DESC LIMIT 1`,
    orgId,
    domain,
  );
}

function newChallenge(orgId: string, domain: string) {
  const t = now();
  run("UPDATE domain_challenges SET superseded_at = ? WHERE org_id = ? AND domain_key = ? AND superseded_at IS NULL AND verified_at IS NULL", t, orgId, domain);
  const value = `wms-verify=${crypto.randomBytes(16).toString("hex")}`; // unique to this organization + domain
  run(
    "INSERT INTO domain_challenges (id, org_id, domain_key, record_name, record_value, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
    newId(), orgId, domain, recordNameFor(domain), value, t + DOMAIN_CHALLENGE_TTL_MS, t,
  );
}

export function listDomains(orgId: string): OrgDomain[] {
  return all<DomainRow>("SELECT id, org_id, domain_key, status FROM organization_domains WHERE org_id = ? ORDER BY created_at", orgId).map((d) => {
    const ch = d.status === "verified" ? undefined : activeChallenge(orgId, d.domain_key);
    return {
      id: d.id,
      domain: d.domain_key,
      status: d.status,
      ...(ch ? { challenge: { recordName: ch.record_name, recordValue: ch.record_value, expiresAt: ch.expires_at } } : {}),
    };
  });
}

export function addDomain(orgId: string, rawDomain: string): { ok: true; domain: OrgDomain } | { ok: false; code: "bad_request" | "consumer_domain"; message: string } {
  const domain = normalizeDomain(rawDomain);
  if (!domain) return { ok: false, code: "bad_request", message: "Enter a valid domain such as example.com." };
  if (classifyDomain(domain) !== "company_candidate") {
    return { ok: false, code: "consumer_domain", message: "Public suffixes and free mailbox domains cannot be company domains." };
  }
  tx(() => {
    const existing = one<{ id: string }>("SELECT id FROM organization_domains WHERE org_id = ? AND domain_key = ?", orgId, domain);
    if (!existing) run("INSERT INTO organization_domains (id, org_id, domain_key, status, created_at) VALUES (?, ?, ?, 'pending', ?)", newId(), orgId, domain, now());
    const ch = activeChallenge(orgId, domain);
    if (!ch || ch.expires_at <= now()) newChallenge(orgId, domain);
  });
  audit("org_domain_added", { ref: orgId, meta: { domain } });
  return { ok: true, domain: listDomains(orgId).find((d) => d.domain === domain)! };
}

export async function checkDomain(orgId: string, domainId: string): Promise<{ ok: true; status: OrgDomain["status"]; message?: string } | { ok: false; code: "not_found" }> {
  const d = one<DomainRow>("SELECT id, org_id, domain_key, status FROM organization_domains WHERE id = ? AND org_id = ?", domainId, orgId);
  if (!d) return { ok: false, code: "not_found" };
  if (d.status === "verified") return { ok: true, status: "verified" };
  if (d.status === "suspended") return { ok: true, status: "suspended", message: "This domain is suspended. Contact the onboarding team." };

  let ch = activeChallenge(orgId, d.domain_key);
  if (!ch || ch.expires_at <= now()) {
    tx(() => newChallenge(orgId, d.domain_key));
    ch = activeChallenge(orgId, d.domain_key);
    return { ok: true, status: d.status, message: "The previous record expired. A new record was issued; publish it and check again." };
  }
  const found = (await lookupTxt(ch.record_name)).includes(ch.record_value);
  if (!found) return { ok: true, status: d.status, message: "Record not found yet. DNS changes can take a while to appear; try again in a few minutes." };

  // The exact issued value was found at the expected name: this is fresh proof of control.
  let status: OrgDomain["status"] = "verified";
  try {
    tx(() => {
      run("UPDATE domain_challenges SET verified_at = ? WHERE id = ?", now(), ch!.id);
      run("UPDATE organization_domains SET status = 'verified', verified_at = ? WHERE id = ?", now(), d.id);
    });
  } catch (error) {
    if (!isUnique(error)) throw error;
    // Another organization already holds a verified claim: a conflicting claim goes to review.
    status = "review";
    run("UPDATE organization_domains SET status = 'review' WHERE id = ?", d.id);
    audit("org_domain_conflict", { ref: orgId, meta: { domain: d.domain_key } });
    return { ok: true, status, message: "Another organization already claims this domain. Your claim was sent for review." };
  }
  audit("org_domain_verified", { ref: orgId, meta: { domain: d.domain_key } });
  maybeActivateFirstAdmin(orgId);
  recheckOrgMemberships(orgId);
  return { ok: true, status };
}

/** Operator decisions on a domain (BIZ-06): suspend, reinstate, or approve a conflicting claim (= transfer). */
export function operatorDomainAction(orgId: string, domainId: string, action: "suspend" | "reinstate" | "approve_review", reason: string): { ok: boolean; code?: string; status?: OrgDomain["status"] } {
  const d = one<DomainRow & { verified_at: number | null }>("SELECT id, org_id, domain_key, status, verified_at FROM organization_domains WHERE id = ? AND org_id = ?", domainId, orgId);
  if (!d) return { ok: false, code: "not_found" };
  if (!reason.trim()) return { ok: false, code: "bad_request" }; // a recorded decision is required
  try {
    tx(() => {
      if (action === "suspend") {
        run("UPDATE organization_domains SET status = 'suspended' WHERE id = ?", d.id);
      } else if (action === "reinstate") {
        if (!d.verified_at) throw new Error("never_verified");
        run("UPDATE organization_domains SET status = 'verified' WHERE id = ?", d.id);
      } else {
        // Transfer: the claim reached "review" only after a valid fresh DNS proof. Suspend the old holder, verify this one.
        if (d.status !== "review") throw new Error("not_in_review");
        run("UPDATE organization_domains SET status = 'suspended' WHERE domain_key = ? AND status = 'verified' AND id <> ?", d.domain_key, d.id);
        run("UPDATE organization_domains SET status = 'verified', verified_at = ? WHERE id = ?", now(), d.id);
      }
      audit("operator_domain_action", { ref: orgId, meta: { action, domain: d.domain_key, reason } });
    });
  } catch (error) {
    return { ok: false, code: error instanceof Error && (error.message === "never_verified" || error.message === "not_in_review") ? "bad_request" : "unavailable" };
  }
  // Everything that depended on the domain is re-checked on the server right away (BIZ-06).
  for (const o of all<{ org_id: string }>("SELECT DISTINCT org_id FROM organization_domains WHERE domain_key = ?", d.domain_key)) {
    recheckOrgMemberships(o.org_id);
    maybeActivateFirstAdmin(o.org_id);
  }
  return { ok: true, status: one<{ status: OrgDomain["status"] }>("SELECT status FROM organization_domains WHERE id = ?", d.id)?.status };
}

/* ------------------------------------------------------------------ */
/* Members (BIZ-05 / BIZ-06)                                           */
/* ------------------------------------------------------------------ */

export function listMembers(orgId: string): OrgMember[] {
  return all<{ user_id: string; display_name: string | null; address: string | null; role: "admin" | "member"; status: OrgMember["status"] }>(
    `SELECT m.user_id, u.display_name, e.address, m.role, m.status
       FROM memberships m JOIN users u ON u.id = m.user_id LEFT JOIN user_emails e ON e.id = m.work_email_id
      WHERE m.org_id = ? AND m.status <> 'removed' ORDER BY m.created_at`,
    orgId,
  ).map((r) => ({ userId: r.user_id, displayName: r.display_name, workEmail: r.address, role: r.role, status: r.status }));
}

export function memberAction(
  orgId: string,
  actorId: string,
  userId: string,
  action: "approve" | "reject" | "remove" | "set_role",
  role?: "admin" | "member",
): { ok: boolean; code?: "not_found" | "bad_request" | "forbidden" } {
  const m = one<{ id: string; org_id: string; role: "admin" | "member"; status: string; work_email_id: string | null }>(
    "SELECT id, org_id, role, status, work_email_id FROM memberships WHERE org_id = ? AND user_id = ?",
    orgId,
    userId,
  );
  if (!m || m.status === "removed") return { ok: false, code: "not_found" };
  const t = now();
  const outcome = tx<"ok" | "bad_request" | "forbidden">(() => {
    if (action === "approve") {
      if (m.status !== "pending" && m.status !== "suspended") return "bad_request";
      if (!eligible(m)) return "bad_request"; // mailbox and domain must still check out
      run("UPDATE memberships SET status = 'active', updated_at = ?, source = CASE WHEN source = 'invitation' THEN source ELSE 'approval' END WHERE id = ?", t, m.id);
    } else if (action === "reject" || action === "remove") {
      if (userId === actorId && m.role === "admin") {
        const others = one<{ n: number }>("SELECT COUNT(*) AS n FROM memberships WHERE org_id = ? AND role = 'admin' AND status = 'active' AND user_id <> ?", orgId, userId);
        if (!others?.n) return "forbidden"; // never remove the last administrator
      }
      run("UPDATE memberships SET status = 'removed', updated_at = ? WHERE id = ?", t, m.id);
    } else {
      if (role !== "admin" && role !== "member") return "bad_request";
      if (m.role === "admin" && role === "member") {
        const others = one<{ n: number }>("SELECT COUNT(*) AS n FROM memberships WHERE org_id = ? AND role = 'admin' AND status = 'active' AND user_id <> ?", orgId, userId);
        if (!others?.n) return "forbidden";
      }
      run("UPDATE memberships SET role = ?, updated_at = ? WHERE id = ?", role, t, m.id);
    }
    audit("membership_changed", { userId: actorId, ref: orgId, meta: { target: userId, action, role } });
    return "ok";
  });
  return outcome === "ok" ? { ok: true } : { ok: false, code: outcome };
}

/* ------------------------------------------------------------------ */
/* Invitations (BIZ-05)                                                */
/* ------------------------------------------------------------------ */

export function listInvitations(orgId: string): OrgInvitation[] {
  return all<{ id: string; email: string; role: "admin" | "member"; expires_at: number; consumed_at: number | null }>(
    "SELECT id, email, role, expires_at, consumed_at FROM invitations WHERE org_id = ? AND revoked_at IS NULL ORDER BY created_at DESC",
    orgId,
  ).map((i) => ({ id: i.id, email: i.email, role: i.role, expiresAt: i.expires_at, consumedAt: i.consumed_at }));
}

export async function createInvitation(orgId: string, inviterId: string, rawEmail: string, role: "admin" | "member"): Promise<{ ok: true; invitation: OrgInvitation } | { ok: false; code: "bad_request"; message: string }> {
  const email = parseEmail(rawEmail);
  if (!email || (role !== "admin" && role !== "member")) return { ok: false, code: "bad_request", message: "Enter a valid work email and a role." };
  // The recipient must be on a domain this organization has VERIFIED (exact domain).
  const domainOk = one("SELECT 1 AS x FROM organization_domains WHERE org_id = ? AND domain_key = ? AND status = 'verified'", orgId, email.domain);
  if (!domainOk) return { ok: false, code: "bad_request", message: "That address is not on a verified domain of this company." };

  const org = loadOrg(orgId)!;
  const token = crypto.randomBytes(32).toString("base64url");
  const id = newId();
  const t = now();
  tx(() => {
    run("UPDATE invitations SET revoked_at = ? WHERE org_id = ? AND email_key = ? AND consumed_at IS NULL AND revoked_at IS NULL", t, orgId, email.key);
    run(
      "INSERT INTO invitations (id, org_id, email_key, email, role, token_hash, invited_by, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
      id, orgId, email.key, email.address, role, sha256(token), inviterId, t + INVITATION_TTL_MS, t,
    );
    audit("invitation_created", { userId: inviterId, ref: orgId, meta: { role } });
  });
  const inviter = one<{ display_name: string | null }>("SELECT display_name FROM users WHERE id = ?", inviterId);
  queueMail({
    kind: "invitation",
    to: email.address,
    ...invitationMail(`${appUrl()}/invite?token=${token}`, org.name, role, inviter?.display_name ?? null),
    dedupeKey: `invite:${id}`,
  });
  await flushOutbox().catch(() => undefined);
  return { ok: true, invitation: { id, email: email.address, role, expiresAt: t + INVITATION_TTL_MS, consumedAt: null } };
}

export function revokeInvitation(orgId: string, invitationId: string): boolean {
  return run("UPDATE invitations SET revoked_at = ? WHERE id = ? AND org_id = ? AND consumed_at IS NULL AND revoked_at IS NULL", now(), invitationId, orgId) === 1;
}

/** The invitee must be signed in with a verified work mailbox that IS the invited address; it grants only that organization and role. */
export function acceptInvitation(userId: string, token: string): { ok: true; orgName: string; role: "admin" | "member"; status: "active" } | { ok: false; code: "invalid_token" | "forbidden"; message?: string } {
  const inv = one<{ id: string; org_id: string; email_key: string; role: "admin" | "member"; expires_at: number; consumed_at: number | null; revoked_at: number | null }>(
    "SELECT id, org_id, email_key, role, expires_at, consumed_at, revoked_at FROM invitations WHERE token_hash = ?",
    sha256(token),
  );
  if (!inv || inv.consumed_at || inv.revoked_at || inv.expires_at <= now()) return { ok: false, code: "invalid_token" };
  const org = loadOrg(inv.org_id);
  const email = one<{ id: string; domain_key: string }>(
    "SELECT id, domain_key FROM user_emails WHERE user_id = ? AND address_key = ? AND status = 'active' AND verified_at IS NOT NULL AND purpose = 'work'",
    userId,
    inv.email_key,
  );
  const domainOk = one("SELECT 1 AS x FROM organization_domains WHERE org_id = ? AND domain_key = ? AND status = 'verified'", inv.org_id, email?.domain_key ?? "");
  if (!org || org.status !== "active" || !email || !domainOk) {
    // Tell the person (who holds the link) which address it was sent to, so they know which account to use.
    const [local, domain] = inv.email_key.split("@");
    const shown = local && domain ? `${local[0]}•••@${domain}` : "the invited work email";
    return {
      ok: false,
      code: "forbidden",
      message: `This invitation was sent to ${shown}. Your account does not have that work email verified, so it cannot accept the invitation.`,
    };
  }

  const done = tx(() => {
    if (run("UPDATE invitations SET consumed_at = ? WHERE id = ? AND consumed_at IS NULL", now(), inv.id) !== 1) return false; // single use
    upsertMembership(userId, inv.org_id, inv.role, "active", email.id, "invitation");
    audit("invitation_accepted", { userId, ref: inv.org_id, meta: { role: inv.role } });
    return true;
  });
  return done ? { ok: true, orgName: org.name, role: inv.role, status: "active" } : { ok: false, code: "invalid_token" };
}
