import { orgRoute } from "@/server/auth/route";
import { memberAction } from "@/server/auth/orgs";

/** Approve, reject, remove or change the role of a member. Administrators only, recent authentication required. */
export const POST = orgRoute(
  ({ body, params, session }) => {
    const action = body.action;
    if (action !== "approve" && action !== "reject" && action !== "remove" && action !== "set_role") return { ok: false, code: "bad_request" };
    const role = body.role === "admin" || body.role === "member" ? body.role : undefined;
    return memberAction(params.orgId, session.userId, params.userId, action, role);
  },
  { write: true, fresh: true },
);
