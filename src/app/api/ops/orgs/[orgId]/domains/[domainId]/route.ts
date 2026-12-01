import { opsRoute } from "@/server/auth/route";
import { operatorDomainAction } from "@/server/auth/orgs";
import { str } from "@/server/http";

/** OPERATOR: suspend / reinstate a domain or approve a conflicting claim (transfer). A reason is required and recorded. */
export const POST = opsRoute(
  ({ body, params }) => {
    const action = body.action;
    if (action !== "suspend" && action !== "reinstate" && action !== "approve_review") return { ok: false, code: "bad_request" };
    return operatorDomainAction(params.orgId, params.domainId, action, str(body.reason, 300));
  },
  { write: true },
);
