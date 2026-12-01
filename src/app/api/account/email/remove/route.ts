import { removeEmail } from "@/server/auth/account-email";
import { sessionPost } from "@/server/auth/route";
import { str } from "@/server/http";

/** Remove an address. Never the last way to sign in. Memberships that depended on a removed work mailbox are suspended. */
export const POST = sessionPost((body, session) => removeEmail(session.userId, str(body.emailId, 64)), { fresh: true });
