import { newId, now, one, run } from "../db";
import type { CompanyState } from "@/lib/auth-client/contract";
import { registrableDomain } from "./domains";

/**
 * BIZ-03 / BIZ-04 / BIZ-05: what a verified WORK mailbox means for company access.
 *
 * Access to a company needs ALL of: the mailbox is verified, its exact domain is a
 * verified domain of that company, and an invitation was accepted or an administrator
 * approved the membership. A matching domain alone never grants access.
 */

type OrgRow = { org_id: string; name: string };

/** The organization that holds a verified claim on exactly this domain, if any. */
function orgForExactDomain(domainKey: string): OrgRow | undefined {
  return one<OrgRow>(
    `SELECT d.org_id, o.name FROM organization_domains d JOIN organizations o ON o.id = d.org_id
      WHERE d.domain_key = ? AND d.status = 'verified' AND o.status = 'active'`,
    domainKey,
  );
}

function validInvitation(orgId: string, emailKey: string): { id: string; role: "admin" | "member" } | undefined {
  return one<{ id: string; role: "admin" | "member" }>(
    `SELECT id, role FROM invitations
      WHERE org_id = ? AND email_key = ? AND consumed_at IS NULL AND revoked_at IS NULL AND expires_at > ?
      ORDER BY created_at DESC LIMIT 1`,
    orgId,
    emailKey,
    now(),
  );
}

/** What to tell the person right after their work mailbox code succeeded (no account exists yet). */
export function companyStateFor(domainKey: string, emailKey: string): CompanyState {
  const org = orgForExactDomain(domainKey);
  if (org) {
    const invite = validInvitation(org.org_id, emailKey);
    return invite ? { state: "active", orgName: org.name, role: invite.role } : { state: "awaiting_approval", orgName: org.name };
  }
  // Lookalike spelling, an extra suffix, or a subdomain nobody approved: it must NOT match the company.
  const parent = registrableDomain(domainKey);
  if (parent && parent !== domainKey && orgForExactDomain(parent)) return { state: "no_match", domain: domainKey };
  return { state: "domain_not_registered", domain: domainKey };
}

/**
 * Called when an account is created or a work mailbox is verified for an existing account.
 * Invitation -> active membership (consumed once). No invitation -> a pending membership the
 * administrator can approve. Never touches any other company.
 */
export function activateWorkMembership(args: { userId: string; emailId: string; domainKey: string; emailKey: string }): CompanyState {
  const org = orgForExactDomain(args.domainKey);
  if (!org) return companyStateFor(args.domainKey, args.emailKey);
  const t = now();
  const invite = validInvitation(org.org_id, args.emailKey);
  if (invite) {
    // Single use: consume it atomically.
    const consumed = run("UPDATE invitations SET consumed_at = ? WHERE id = ? AND consumed_at IS NULL", t, invite.id);
    if (consumed === 1) {
      upsertMembership(args.userId, org.org_id, invite.role, "active", args.emailId, "invitation");
      return { state: "active", orgName: org.name, role: invite.role };
    }
  }
  upsertMembership(args.userId, org.org_id, "member", "pending", args.emailId, "approval");
  return { state: "awaiting_approval", orgName: org.name };
}

export function upsertMembership(
  userId: string,
  orgId: string,
  role: "admin" | "member",
  status: "pending" | "active",
  emailId: string,
  source: "invitation" | "approval" | "first_admin",
): void {
  const t = now();
  const existing = one<{ id: string; status: string }>("SELECT id, status FROM memberships WHERE user_id = ? AND org_id = ?", userId, orgId);
  if (!existing) {
    run(
      `INSERT INTO memberships (id, user_id, org_id, role, status, work_email_id, source, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      newId(), userId, orgId, role, status, emailId, source, t, t,
    );
    return;
  }
  // Never downgrade an active membership; a removed one only comes back through an invitation/approval.
  if (existing.status === "active" && status === "pending") return;
  run(
    "UPDATE memberships SET role = ?, status = ?, work_email_id = ?, source = ?, updated_at = ? WHERE id = ?",
    role, status, emailId, source, t, existing.id,
  );
}
