import { acceptInvitation } from "@/server/auth/orgs";
import { sessionPost } from "@/server/auth/route";
import { str } from "@/server/http";

/** Accept an invitation. The signed-in person must have a verified work mailbox that IS the invited address. */
export const POST = sessionPost((body, session) => acceptInvitation(session.userId, str(body.token, 200)));
