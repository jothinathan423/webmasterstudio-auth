import { opsRoute } from "@/server/auth/route";
import { createOrganization } from "@/server/auth/orgs";
import { all } from "@/server/db";
import { appUrl } from "@/server/config";
import { str } from "@/server/http";
import { flushOutbox, queueMail } from "@/server/mail/outbox";
import { companySetupMail } from "@/server/mail/templates";

/**
 * OPERATOR: create a pending company and record who is nominated as first administrator (BIZ-01).
 * The operator must have confirmed the nominee through an independent company contact BEFORE calling this.
 * Auth: the operator screen's sign-in cookie, or the header x-ops-token = OPS_API_TOKEN.
 * The nominated person is emailed the company set-up link. A company that already exists for the domain is refused.
 */
export const POST = opsRoute(
  async ({ body }) => {
    const created = createOrganization({ name: str(body.name, 120), domain: str(body.domain, 253), nomineeEmail: str(body.nomineeEmail, 320) });
    if (!created.ok) return created;
    const link = `${appUrl()}/org/${created.orgId}`;
    queueMail({
      kind: "company_setup",
      to: created.nomineeEmail,
      ...companySetupMail(link, created.orgName, created.domain.domain, created.nomineeEmail),
      dedupeKey: `setup:${created.orgId}`,
    });
    // Sending is best effort: the company exists either way, and the queue retries failures.
    await flushOutbox().catch(() => undefined);
    return { ...created, emailQueued: true };
  },
  { write: true },
);

export const GET = opsRoute(() => ({
  ok: true,
  organizations: all(
    `SELECT o.id, o.name, o.status, o.nominee_email, o.created_at,
            (SELECT d.domain_key FROM organization_domains d WHERE d.org_id = o.id ORDER BY d.created_at LIMIT 1) AS domain,
            (SELECT d.status FROM organization_domains d WHERE d.org_id = o.id ORDER BY d.created_at LIMIT 1) AS domain_status
       FROM organizations o ORDER BY o.created_at DESC LIMIT 100`,
  ),
}));
