import { orgRoute } from "@/server/auth/route";
import { createInvitation, listInvitations } from "@/server/auth/orgs";
import { str } from "@/server/http";

export const GET = orgRoute(({ params }) => ({ ok: true, invitations: listInvitations(params.orgId) }));

export const POST = orgRoute(
  ({ body, params, session }) =>
    createInvitation(params.orgId, session.userId, str(body.email, 320), body.role === "admin" ? "admin" : "member"),
  { write: true, fresh: true },
);
