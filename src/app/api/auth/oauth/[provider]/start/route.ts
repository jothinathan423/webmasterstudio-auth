import { NextResponse } from "next/server";
import { appUrl } from "@/server/config";
import { clientIp } from "@/server/http";
import { ipHash, rateLimit } from "@/server/auth/security";
import { adapterFor, isConfigured } from "@/server/oauth/config";
import { beginAuthorization, safeReturnTo } from "@/server/oauth/engine";

/** GET /api/auth/oauth/{provider}/start?mode=personal|business&returnTo=/dashboard&remember=1 : full-page redirect to the provider. */
export async function GET(req: Request, route: { params: Promise<{ provider: string }> }) {
  const { provider } = await route.params;
  const go = (path: string) => NextResponse.redirect(new URL(path, appUrl()), { status: 303, headers: { "Cache-Control": "no-store" } });

  const adapter = adapterFor(provider);
  if (!adapter || !isConfigured(adapter)) return go(`/?error=not_configured&provider=${encodeURIComponent(provider.slice(0, 40))}`);
  if (!rateLimit(`oauth:start:${ipHash(clientIp(req))}`, { limit: 30, windowMs: 10 * 60_000 }).allowed) return go(`/?error=provider_error&provider=${adapter.id}`);

  const q = new URL(req.url).searchParams;
  try {
    const url = await beginAuthorization({
      adapter,
      intent: "signin",
      mode: q.get("mode") === "business" ? "business" : "personal",
      returnTo: safeReturnTo(q.get("returnTo")),
      remember: q.get("remember") === "1",
    });
    return NextResponse.redirect(url, { status: 303, headers: { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
  } catch {
    return go(`/?error=provider_error&provider=${adapter.id}`);
  }
}
