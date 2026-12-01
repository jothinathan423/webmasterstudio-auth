import { orgRoute } from "@/server/auth/route";
import { addDomain, listDomains } from "@/server/auth/orgs";
import { str } from "@/server/http";

export const GET = orgRoute(({ params }) => ({ ok: true, domains: listDomains(params.orgId) }), { allowNominee: true });

/** Add a domain and get its DNS TXT challenge. Needs recent authentication. */
export const POST = orgRoute(({ body, params }) => addDomain(params.orgId, str(body.domain, 253)), { write: true, fresh: true, allowNominee: true });
