import { opsRoute } from "@/server/auth/route";
import { createOrganization } from "@/server/auth/orgs";
import { all } from "@/server/db";
import { str } from "@/server/http";

/**
 * OPERATOR: create a pending company and record who is nominated as first administrator (BIZ-01).
 * The operator must have confirmed the nominee through an independent company contact BEFORE calling this.
 * Header: x-ops-token = OPS_API_TOKEN.
 */
export const POST = opsRoute(({ body }) => createOrganization({ name: str(body.name, 120), domain: str(body.domain, 253), nomineeEmail: str(body.nomineeEmail, 320) }), { write: true });

export const GET = opsRoute(() => ({
  ok: true,
  organizations: all("SELECT id, name, status, nominee_email, created_at FROM organizations ORDER BY created_at DESC LIMIT 100"),
}));
