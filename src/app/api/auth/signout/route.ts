import { audit } from "@/server/auth/security";
import { csrfValid, destroySession, getSession } from "@/server/auth/session";
import { assertSameOrigin, json } from "@/server/http";

/** Sign-out revokes the SERVER session, so a signed-out browser cannot reopen a protected page. */
export async function POST(req: Request) {
  const blocked = assertSameOrigin(req); // SEC-03: same origin + JSON, like every other state-changing endpoint
  if (blocked) return blocked;
  const session = await getSession();
  if (session && !csrfValid(session, req)) return json({ ok: false, code: "forbidden" }, 403);
  if (session) audit("signout", { userId: session.userId });
  await destroySession();
  return json({ ok: true });
}
