import { operatorLogout } from "@/server/auth/operator";
import { assertSameOrigin, json } from "@/server/http";

/** OPERATOR sign-out: drops the operator cookie. */
export async function POST(req: Request) {
  const blocked = assertSameOrigin(req);
  if (blocked) return blocked;
  await operatorLogout();
  return json({ ok: true });
}
