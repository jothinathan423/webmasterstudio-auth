import { assertSameOrigin, json } from "@/server/http";
import { csrfValid, getSession } from "@/server/auth/session";
import { one } from "@/server/db";
import { adapterFor, isConfigured } from "@/server/oauth/config";
import { beginAuthorization } from "@/server/oauth/engine";

/** POST /api/auth/oauth/{provider}/reauth  [csrf] -> { ok: true, url }. Only for a provider already linked to this person. */
export async function POST(req: Request, route: { params: Promise<{ provider: string }> }) {
  const blocked = assertSameOrigin(req);
  if (blocked) return blocked;
  const session = await getSession();
  if (!session) return json({ ok: false, code: "forbidden" }, 401);
  if (!csrfValid(session, req)) return json({ ok: false, code: "forbidden" }, 403);

  const { provider } = await route.params;
  const adapter = adapterFor(provider);
  if (!adapter || !isConfigured(adapter)) return json({ ok: false, code: "bad_request" }, 400);
  if (!one("SELECT 1 AS x FROM identities WHERE user_id = ? AND provider = ?", session.userId, adapter.id)) return json({ ok: false, code: "bad_request" }, 400);
  try {
    const url = await beginAuthorization({ adapter, intent: "reauth", userId: session.userId, mode: "personal", returnTo: "/account", remember: session.remember });
    return json({ ok: true, url });
  } catch {
    return json({ ok: false, code: "unavailable" }, 503);
  }
}
