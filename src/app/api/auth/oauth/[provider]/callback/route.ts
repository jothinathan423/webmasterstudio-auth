import { NextResponse } from "next/server";
import { appUrl } from "@/server/config";
import { clientIp } from "@/server/http";
import { adapterFor } from "@/server/oauth/config";
import { handleCallback } from "@/server/oauth/engine";

/** GET /api/auth/oauth/{provider}/callback : where the provider sends the person back. Always ends in a redirect. */
export async function GET(req: Request, route: { params: Promise<{ provider: string }> }) {
  const { provider } = await route.params;
  const go = (path: string) =>
    NextResponse.redirect(new URL(path, appUrl()), { status: 303, headers: { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });

  const adapter = adapterFor(provider);
  if (!adapter) return go("/?error=not_configured");
  try {
    return go(await handleCallback(adapter, new URL(req.url).searchParams, { ip: clientIp(req), userAgent: req.headers.get("user-agent") }));
  } catch (error) {
    console.error(`[oauth:${adapter.id}] callback error:`, error instanceof Error ? error.message.slice(0, 120) : "error");
    return go(`/?error=provider_error&provider=${adapter.id}`);
  }
}
