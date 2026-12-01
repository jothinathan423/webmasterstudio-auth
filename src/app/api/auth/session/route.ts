import { loadSessionUser } from "@/server/auth/service";
import { getSession, isFresh } from "@/server/auth/session";
import { json } from "@/server/http";

/** Who is signed in right now. The UI calls this on load; it also hands out the CSRF token. */
export async function GET() {
  const session = await getSession();
  if (!session) return json({ authenticated: false });
  const user = loadSessionUser(session.userId);
  if (!user) return json({ authenticated: false });
  return json({
    authenticated: true,
    csrf: session.csrf,
    user,
    session: { method: session.method, remember: session.remember, authTime: session.authTime, fresh: isFresh(session) },
  });
}
