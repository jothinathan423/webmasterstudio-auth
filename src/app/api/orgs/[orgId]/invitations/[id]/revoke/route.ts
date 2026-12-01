import { orgRoute } from "@/server/auth/route";
import { revokeInvitation } from "@/server/auth/orgs";

export const POST = orgRoute(({ params }) => (revokeInvitation(params.orgId, params.id) ? { ok: true } : { ok: false, code: "not_found" }), {
  write: true,
  fresh: true,
});
