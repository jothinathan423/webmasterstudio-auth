import { orgRoute } from "@/server/auth/route";
import { checkDomain } from "@/server/auth/orgs";

/** "Check DNS": looks for the exact issued value at the expected record name. Tolerates propagation delay. */
export const POST = orgRoute(({ params }) => checkDomain(params.orgId, params.domainId), { write: true, fresh: true, allowNominee: true });
