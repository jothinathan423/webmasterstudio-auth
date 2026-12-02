import crypto from "node:crypto";
import { assertSameOrigin, clientIp, json, readJson } from "../http";
import { csrfValid, getSession, isFresh, type SessionInfo } from "./session";
import { orgAccess, type OrgAccess } from "./orgs";
import { ipHash, rateLimit } from "./security";
import { operatorConfigured, operatorSignedIn } from "./operator";

/** Wrappers that give every route the same safety checks and error handling. */

const STATUS: Record<string, number> = {
  bad_request: 400,
  forbidden: 403,
  rate_limited: 429,
  too_soon: 429,
  invalid_credentials: 401,
  recent_auth_required: 401,
  incorrect: 400,
  locked: 429,
  expired: 410,
  superseded: 409,
  proof_expired: 410,
  invalid_token: 400,
  weak_password: 422,
  consumer_domain: 422,
  company_domain: 422,
  already_exists: 409,
  not_found: 404,
  unavailable: 503,
};

type Result = { ok: boolean; code?: string; retryAfterSeconds?: number };

export function respond(result: Result) {
  if (result.ok) return json(result, 200);
  const headers: Record<string, string> = {};
  if (result.retryAfterSeconds) headers["Retry-After"] = String(result.retryAfterSeconds);
  return json(result, STATUS[result.code ?? ""] ?? 400, headers);
}

export type Ctx = { ip: string; userAgent: string | null };

/** For endpoints a signed-out visitor uses (email codes, sign-in, recovery). */
export function publicPost(handler: (body: Record<string, unknown>, ctx: Ctx) => Promise<Result> | Result) {
  return async (req: Request) => {
    const blocked = assertSameOrigin(req);
    if (blocked) return blocked;
    const body = await readJson(req);
    if (!body) return json({ ok: false, code: "bad_request" }, 400);
    try {
      return respond(await handler(body, { ip: clientIp(req), userAgent: req.headers.get("user-agent") }));
    } catch (error) {
      console.error("[auth] unexpected error", error instanceof Error ? error.message : error);
      return json({ ok: false, code: "unavailable" }, 503);
    }
  };
}

/** For signed-in, state-changing endpoints: needs a valid session AND the CSRF token. `fresh` also needs recent authentication. */
export function sessionPost(
  handler: (body: Record<string, unknown>, session: SessionInfo, ctx: Ctx) => Promise<Result> | Result,
  opts: { fresh?: boolean } = {},
) {
  return async (req: Request) => {
    const blocked = assertSameOrigin(req);
    if (blocked) return blocked;
    const session = await getSession();
    if (!session) return json({ ok: false, code: "forbidden" }, 401);
    if (!csrfValid(session, req)) return json({ ok: false, code: "forbidden" }, 403);
    if (opts.fresh && !isFresh(session)) return json({ ok: false, code: "recent_auth_required" }, 401);
    const body = (await readJson(req)) ?? {};
    try {
      return respond(await handler(body, session, { ip: clientIp(req), userAgent: req.headers.get("user-agent") }));
    } catch (error) {
      console.error("[auth] unexpected error", error instanceof Error ? error.message : error);
      return json({ ok: false, code: "unavailable" }, 503);
    }
  };
}

/* ---------------- company routes (dynamic [orgId]) ---------------- */

type Params = Record<string, string>;
type RouteCtx = { params: Promise<Params> };

/**
 * Company routes. Access is decided on the SERVER on every call (membership active + mailbox + verified domain).
 *  allow:  which access levels may call it ("admin" always; "nominee" = the designated first administrator while the company is pending)
 *  write:  state-changing => needs CSRF; `fresh` => needs recent authentication (OPS-02)
 */
export function orgRoute(
  handler: (args: { body: Record<string, unknown>; session: SessionInfo; access: Exclude<OrgAccess, null>; params: Params; ctx: Ctx }) => Promise<Result | Record<string, unknown>> | Result | Record<string, unknown>,
  opts: { write?: boolean; fresh?: boolean; allowNominee?: boolean } = {},
) {
  return async (req: Request, route: RouteCtx) => {
    try {
      if (opts.write) {
        const blocked = assertSameOrigin(req);
        if (blocked) return blocked;
      }
      const session = await getSession();
      if (!session) return json({ ok: false, code: "forbidden" }, 401);
      if (opts.write && !csrfValid(session, req)) return json({ ok: false, code: "forbidden" }, 403);
      const params = await route.params;
      const access = orgAccess(session.userId, params.orgId);
      const allowed = access === "admin" || (opts.allowNominee && access === "nominee");
      if (!access || !allowed) return json({ ok: false, code: "forbidden" }, 403); // same answer for "no such company" and "not allowed"
      if (opts.fresh && !isFresh(session)) return json({ ok: false, code: "recent_auth_required" }, 401);
      const body = opts.write ? ((await readJson(req)) ?? {}) : {};
      const result = await handler({ body, session, access, params, ctx: { ip: clientIp(req), userAgent: req.headers.get("user-agent") } });
      return respond(result as Result);
    } catch (error) {
      console.error("[auth] unexpected error", error instanceof Error ? error.message : error);
      return json({ ok: false, code: "unavailable" }, 503);
    }
  };
}

/** Operator endpoints (onboarding team). Disabled unless OPS_API_TOKEN is set; compared in constant time. */
export function opsRoute(handler: (args: { body: Record<string, unknown>; params: Params }) => Promise<Result | Record<string, unknown>> | Result | Record<string, unknown>, opts: { write?: boolean } = {}) {
  return async (req: Request, route: { params: Promise<Params> }) => {
    const token = process.env.OPS_API_TOKEN;
    const tokenOn = Boolean(token) && (token as string).length >= 24;
    if (!tokenOn && !operatorConfigured()) return json({ ok: false, code: "not_found" }, 404);
    // Slow down anyone guessing credentials (counted per source, whatever they send).
    const limited = rateLimit(`ops:${ipHash(clientIp(req))}`, { limit: 120, windowMs: 15 * 60_000 });
    if (!limited.allowed) return json({ ok: false, code: "rate_limited", retryAfterSeconds: Math.ceil(limited.retryAfterMs / 1000) }, 429);

    // Two ways in: the x-ops-token header (scripts), or the operator's signed-in cookie (the operator screen).
    const supplied = req.headers.get("x-ops-token");
    let allowed = false;
    if (supplied !== null) {
      if (!tokenOn) return json({ ok: false, code: "forbidden" }, 403);
      const a = crypto.createHash("sha256").update(supplied).digest();
      const b = crypto.createHash("sha256").update(token as string).digest();
      allowed = crypto.timingSafeEqual(a, b);
    } else if (await operatorSignedIn()) {
      // A cookie is sent by the browser on its own, so state-changing calls also need the same-origin checks.
      if (opts.write) {
        const blocked = assertSameOrigin(req);
        if (blocked) return blocked;
      }
      allowed = true;
    }
    if (!allowed) return json({ ok: false, code: "forbidden" }, 403);
    try {
      if (opts.write) {
        const type = req.headers.get("content-type") ?? "";
        if (!type.toLowerCase().startsWith("application/json")) return json({ ok: false, code: "bad_request" }, 415);
      }
      const params = await route.params;
      const body = opts.write ? ((await readJson(req)) ?? {}) : {};
      return respond((await handler({ body, params })) as Result);
    } catch (error) {
      console.error("[ops] unexpected error", error instanceof Error ? error.message : error);
      return json({ ok: false, code: "unavailable" }, 503);
    }
  };
}
