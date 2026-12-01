import { startAddressChange } from "@/server/auth/account-email";
import { sessionPost } from "@/server/auth/route";
import { str } from "@/server/http";

/** MAIL-06: start changing a verified address. Needs recent authentication. Nothing changes until the code is confirmed. */
export const POST = sessionPost(
  (body, session, ctx) => startAddressChange({ userId: session.userId, email: str(body.email, 320), kind: "change", replaceEmailId: str(body.emailId, 64) || undefined, ip: ctx.ip }),
  { fresh: true },
);
