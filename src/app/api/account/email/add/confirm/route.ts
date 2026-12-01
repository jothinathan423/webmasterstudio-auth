import { confirmAddressChange } from "@/server/auth/account-email";
import { sessionPost } from "@/server/auth/route";
import { str } from "@/server/http";

/** Response includes `company` (see CompanyState) so the UI can show "Work email verified" + the company result. */
export const POST = sessionPost(
  (body, session, ctx) => confirmAddressChange({ userId: session.userId, changeId: str(body.changeId, 64), code: str(body.code, 32), ip: ctx.ip }),
  { fresh: true },
);
