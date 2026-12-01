import { orgRoute } from "@/server/auth/route";
import { listMembers } from "@/server/auth/orgs";

export const GET = orgRoute(({ params }) => ({ ok: true, members: listMembers(params.orgId) }));
