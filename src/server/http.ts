import { NextResponse } from "next/server";
import { appUrl, isProd } from "./config";

/** Tiny helpers for the route handlers. */

export function json(body: unknown, status = 200, headers: Record<string, string> = {}): NextResponse {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer", ...headers },
  });
}

/**
 * The caller's address, used only for rate limits and abuse analysis (SEC-01).
 * X-Forwarded-For is just a header the caller can set, so in PRODUCTION it is trusted only
 * when TRUST_PROXY=1, which must be set ONLY when a reverse proxy/CDN you control overwrites
 * that header on every request. Without it, all callers share one bucket ("untrusted") rather
 * than letting an attacker dodge the limits by inventing addresses. In development the header
 * is honoured so tests can simulate different visitors.
 */
export function clientIp(req: Request): string {
  if (isProd && process.env.TRUST_PROXY !== "1") return "untrusted";
  const forwarded = req.headers.get("x-forwarded-for");
  return (forwarded?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || "127.0.0.1").slice(0, 64);
}

/**
 * CSRF defence for state-changing requests: the request must be JSON (which a
 * cross-site form cannot send without a CORS preflight) and, when the browser
 * says where it came from, that origin must be ours.
 */
export function assertSameOrigin(req: Request): NextResponse | null {
  const type = req.headers.get("content-type") ?? "";
  if (!type.toLowerCase().startsWith("application/json")) return json({ ok: false, code: "bad_request" }, 415);
  const origin = req.headers.get("origin");
  if (origin) {
    const allowed = new Set([appUrl(), new URL(req.url).origin]);
    if (!allowed.has(origin)) return json({ ok: false, code: "forbidden" }, 403);
  }
  const site = req.headers.get("sec-fetch-site");
  if (site && !["same-origin", "same-site", "none"].includes(site)) return json({ ok: false, code: "forbidden" }, 403);
  return null;
}

export async function readJson<T extends Record<string, unknown>>(req: Request): Promise<T | null> {
  try {
    const data = (await req.json()) as unknown;
    return data && typeof data === "object" && !Array.isArray(data) ? (data as T) : null;
  } catch {
    return null;
  }
}

export const str = (value: unknown, max = 512): string => (typeof value === "string" ? value.slice(0, max) : "");
