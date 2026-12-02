import { respond } from "@/server/auth/route";
import { operatorLogin } from "@/server/auth/operator";
import { assertSameOrigin, clientIp, json, readJson, str } from "@/server/http";

/** OPERATOR sign-in with the user name and password set in the server settings. */
export async function POST(req: Request) {
  const blocked = assertSameOrigin(req);
  if (blocked) return blocked;
  const body = await readJson(req);
  if (!body) return json({ ok: false, code: "bad_request" }, 400);
  try {
    return respond(await operatorLogin(str(body.username, 100), str(body.password, 256), clientIp(req)));
  } catch (error) {
    console.error("[ops] login error", error instanceof Error ? error.message : error);
    return json({ ok: false, code: "unavailable" }, 503);
  }
}
