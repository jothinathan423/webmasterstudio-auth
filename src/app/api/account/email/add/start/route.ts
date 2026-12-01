import { startAddressChange } from "@/server/auth/account-email";
import { sessionPost } from "@/server/auth/route";
import { str } from "@/server/http";

/** BIZ-04: verify a separate WORK mailbox for the signed-in person (also when they arrived through a provider). */
export const POST = sessionPost((body, session, ctx) => startAddressChange({ userId: session.userId, email: str(body.email, 320), kind: "add_work", ip: ctx.ip }), { fresh: true });
