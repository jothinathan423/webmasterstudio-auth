import { assertSameOrigin, json } from "@/server/http";
import { csrfValid, getSession, isFresh } from "@/server/auth/session";
import { adapterFor, isConfigured } from "@/server/oauth/config";
import { beginAuthorization } from "@/server/oauth/engine";

/** POST /api/auth/oauth/{provider}/link  [csrf] [fresh] -> { ok: true, url }. The browser then goes to that URL. */
export async function POST(req: Request, route: { params: Promise<{ provider: string }> }) {
  const blocked = assertSameOrigin(req);
  if (blocked) return blocked;
  const session = await getSession();
  if (!session) return json({ ok: false, code: "forbidden" }, 401);
  if (!csrfValid(session, req)) return json({ ok: false, code: "forbidden" }, 403);
  if (!isFresh(session)) return json({ ok: false, code: "recent_auth_required" }, 401);

  const { provider } = await route.params;
  const adapter = adapterFor(provider);
  if (!adapter || !isConfigured(adapter)) return json({ ok: false, code: "bad_request" }, 400);
  try {
    const url = await beginAuthorization({ adapter, intent: "link", userId: session.userId, mode: "personal", returnTo: "/account", remember: session.remember });
    return json({ ok: true, url });
  } catch {
    return json({ ok: false, code: "unavailable" }, 503);
  }
}
