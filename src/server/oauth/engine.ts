import crypto from "node:crypto";
import { cookies } from "next/headers";
import { createRemoteJWKSet, jwtVerify } from "jose";
import type { EmailMode } from "@/lib/auth-client/contract";
import { secureCookies } from "../config";
import { newId, now, one, run } from "../db";
import { maskEmail, parseEmail } from "../auth/email-address";
import { audit, ipHash, randomToken, rateLimit, safeEqualHex, sha256 } from "../auth/security";
import { destroySession, createSession, getSession, markFresh } from "../auth/session";
import { startEmailJourney } from "../auth/service";
import { credentialsFor, redirectUriFor } from "./config";
import type { ProviderAdapter, ProviderProfile } from "./types";

/**
 * FED-01/02/03: the server-side authorization-code flow with PKCE.
 *
 *  - state: random, one use, 10 minutes, stored only as a hash; it is bound to the browser that
 *    started the flow through a short-lived HttpOnly cookie, so a callback replayed from another
 *    browser (login CSRF) is refused
 *  - PKCE (S256) and, for OpenID Connect, a nonce checked inside the signature-verified ID token
 *  - tokens are used once on the server and never stored, logged or sent to the browser
 *  - the provider's address is only a SUGGESTION. A provider can never create or take over an
 *    account by claiming an address: existing addresses require signing in first and linking
 *    (link_required), new people prove the address with an emailed code
 */

const BIND_COOKIE = secureCookies ? "__Host-wms_oauth" : "wms_oauth";
const TX_TTL_MS = 10 * 60_000;
const PENDING_TTL_MS = 60 * 60_000;
const HTTP_TIMEOUT_MS = 10_000;

export type Ctx = { ip: string; userAgent: string | null };
export type Intent = "signin" | "link" | "reauth";

export function safeReturnTo(value: string | null | undefined): string {
  const v = value ?? "";
  if (!v || v.length > 200 || !v.startsWith("/") || v.startsWith("//") || v.startsWith("/api") || /[\\\u0000-\u001f\u007f]/.test(v)) return "/dashboard";
  return v;
}

const b64url = (buf: Buffer): string => buf.toString("base64url");

/* ------------------------------------------------------------------ */
/* Step 1: build the authorization URL                                  */
/* ------------------------------------------------------------------ */

export async function beginAuthorization(args: {
  adapter: ProviderAdapter;
  intent: Intent;
  userId?: string;
  mode: EmailMode;
  returnTo: string;
  remember: boolean;
}): Promise<string> {
  const creds = credentialsFor(args.adapter);
  if (!creds) throw new Error("provider not configured");
  const t = now();
  run("DELETE FROM oauth_transactions WHERE expires_at < ?", t - 60 * 60_000);

  const state = randomToken(32);
  const verifier = randomToken(48);
  const nonce = args.adapter.kind === "oidc" ? randomToken(24) : null;
  const binding = randomToken(24);

  run(
    `INSERT INTO oauth_transactions (state_hash, provider, intent, user_id, browser_hash, code_verifier, nonce, email_mode, return_to, expires_at, created_at, remember)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    sha256(state),
    args.adapter.id,
    args.intent,
    args.userId ?? null,
    sha256(binding),
    verifier,
    nonce,
    args.mode,
    safeReturnTo(args.returnTo),
    t + TX_TTL_MS,
    t,
    args.remember ? 1 : 0,
  );

  (await cookies()).set(BIND_COOKIE, binding, { httpOnly: true, secure: secureCookies, sameSite: "lax", path: "/", maxAge: Math.floor(TX_TTL_MS / 1000) });

  const url = new URL(args.adapter.authorizeUrl);
  const q = url.searchParams;
  q.set("response_type", "code");
  q.set("client_id", creds.clientId);
  q.set("redirect_uri", redirectUriFor(args.adapter));
  q.set("scope", args.adapter.scopes.join(" "));
  q.set("state", state);
  q.set("code_challenge", b64url(crypto.createHash("sha256").update(verifier).digest()));
  q.set("code_challenge_method", "S256");
  if (nonce) q.set("nonce", nonce);
  for (const [k, v] of Object.entries(args.adapter.extraAuthParams ?? {})) {
    if (!["state", "nonce", "code_challenge", "code_challenge_method", "client_id", "redirect_uri", "response_type"].includes(k)) q.set(k, v);
  }
  return url.toString();
}

/* ------------------------------------------------------------------ */
/* Step 2: the callback                                                 */
/* ------------------------------------------------------------------ */

type Tx = {
  state_hash: string;
  provider: string;
  intent: Intent;
  user_id: string | null;
  browser_hash: string;
  code_verifier: string | null;
  nonce: string | null;
  email_mode: EmailMode | null;
  return_to: string;
  expires_at: number;
  consumed_at: number | null;
  remember: number;
};

const errorRedirect = (adapter: ProviderAdapter, code: string, intent: Intent = "signin"): string =>
  intent === "link"
    ? `/account?link_error=${encodeURIComponent(code)}&provider=${adapter.id}`
    : intent === "reauth"
      ? `/account?reauth_error=${encodeURIComponent(code)}&provider=${adapter.id}`
      : `/?error=${encodeURIComponent(code)}&provider=${adapter.id}`;

/** Returns the in-app path to redirect to. Never throws: every failure becomes a neutral error code. */
export async function handleCallback(adapter: ProviderAdapter, params: URLSearchParams, ctx: Ctx): Promise<string> {
  if (!rateLimit(`oauth:cb:${ipHash(ctx.ip)}`, { limit: 60, windowMs: 10 * 60_000 }).allowed) return errorRedirect(adapter, "provider_error");

  // 1. state: known, unexpired, unused, this provider, this browser
  const state = params.get("state") ?? "";
  if (state.length < 20 || state.length > 200) return errorRedirect(adapter, "state_invalid");
  const jar = await cookies();
  const binding = jar.get(BIND_COOKIE)?.value ?? "";
  const tx = one<Tx>("SELECT * FROM oauth_transactions WHERE state_hash = ?", sha256(state));
  const intent: Intent = tx?.intent ?? "signin";
  if (
    !tx ||
    tx.provider !== adapter.id ||
    tx.consumed_at ||
    tx.expires_at <= now() ||
    !binding ||
    !safeEqualHex(sha256(binding), tx.browser_hash)
  ) {
    return errorRedirect(adapter, "state_invalid", intent);
  }
  // Single use, atomically.
  if (run("UPDATE oauth_transactions SET consumed_at = ? WHERE state_hash = ? AND consumed_at IS NULL", now(), tx.state_hash) !== 1) {
    return errorRedirect(adapter, "state_invalid", intent);
  }
  jar.delete(BIND_COOKIE);

  // 2. the provider reported a problem or the person said no
  const providerError = params.get("error");
  if (providerError) return errorRedirect(adapter, providerError === "access_denied" ? "access_denied" : "provider_error", intent);
  const code = params.get("code") ?? "";
  if (!code || code.length > 4096) return errorRedirect(adapter, "provider_error", intent);

  const creds = credentialsFor(adapter);
  if (!creds) return errorRedirect(adapter, "not_configured", intent);

  // 3. code -> tokens -> verified profile
  let identity: { issuer: string; profile: ProviderProfile };
  try {
    identity = await fetchIdentity(adapter, creds, code, tx);
  } catch (error) {
    // Never log provider responses: they can contain tokens. Only the kind of failure.
    console.error(`[oauth:${adapter.id}] sign-in failed:`, error instanceof Error ? error.message.slice(0, 120) : "error");
    audit("oauth_failed", { ip: ctx.ip, meta: { provider: adapter.id } });
    return errorRedirect(adapter, "provider_error", intent);
  }

  if (intent === "link") return finishLink(adapter, tx, identity, ctx);
  if (intent === "reauth") return finishReauth(adapter, tx, identity, ctx);
  return finishSignIn(adapter, tx, identity, ctx);
}

/* ---------------- token exchange + verification ---------------- */

const jwksCache = new Map<string, ReturnType<typeof createRemoteJWKSet>>();
const jwksFor = (uri: string) => {
  let set = jwksCache.get(uri);
  if (!set) {
    set = createRemoteJWKSet(new URL(uri), { timeoutDuration: HTTP_TIMEOUT_MS, cooldownDuration: 30_000 });
    jwksCache.set(uri, set);
  }
  return set;
};

const normalizeIssuer = (adapter: ProviderAdapter, iss: string): string =>
  adapter.id === "google" ? "https://accounts.google.com" : iss;

async function fetchJson(url: string, init: RequestInit): Promise<Record<string, unknown>> {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(HTTP_TIMEOUT_MS), redirect: "error", cache: "no-store" });
  if (!res.ok) throw new Error(`HTTP ${res.status} from ${new URL(url).host}`);
  const data = (await res.json()) as unknown;
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("unexpected response shape");
  return data as Record<string, unknown>;
}

async function fetchIdentity(
  adapter: ProviderAdapter,
  creds: { clientId: string; clientSecret: string },
  code: string,
  tx: Tx,
): Promise<{ issuer: string; profile: ProviderProfile }> {
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code,
    redirect_uri: redirectUriFor(adapter),
    code_verifier: tx.code_verifier ?? "",
  });
  const headers: Record<string, string> = { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" };
  if (adapter.clientAuth === "basic") {
    headers.Authorization = `Basic ${Buffer.from(`${encodeURIComponent(creds.clientId)}:${encodeURIComponent(creds.clientSecret)}`).toString("base64")}`;
  } else {
    body.set("client_id", creds.clientId);
    body.set("client_secret", creds.clientSecret);
  }
  const tokens = await fetchJson(adapter.tokenUrl, { method: "POST", headers, body });
  const accessToken = typeof tokens.access_token === "string" ? tokens.access_token : "";
  if (!accessToken) throw new Error("no access token");

  let claims: Record<string, unknown> | undefined;
  let issuer: string;

  if (adapter.kind === "oidc") {
    const idToken = typeof tokens.id_token === "string" ? tokens.id_token : "";
    if (!idToken || !adapter.jwksUri || !adapter.isValidIssuer) throw new Error("OIDC provider misconfigured or no ID token");
    // Signature, expiry and audience are checked by jose; issuer and nonce right after (fail closed).
    const { payload } = await jwtVerify(idToken, jwksFor(adapter.jwksUri), { audience: creds.clientId, algorithms: ["RS256"], clockTolerance: 60 });
    const iss = typeof payload.iss === "string" ? payload.iss : "";
    if (!iss || !adapter.isValidIssuer(iss, payload as Record<string, unknown>)) throw new Error("issuer rejected");
    if (!tx.nonce || typeof payload.nonce !== "string" || !safeEqualHex(sha256(payload.nonce), sha256(tx.nonce))) throw new Error("nonce mismatch");
    if (typeof payload.sub !== "string" || !payload.sub) throw new Error("no subject");
    claims = payload as Record<string, unknown>;
    issuer = normalizeIssuer(adapter, iss);
  } else {
    issuer = `oauth2:${adapter.id}`;
  }

  let userinfo: Record<string, unknown> | undefined;
  const needsUserinfo = adapter.kind === "oauth2" || (adapter.userinfoUrl && typeof claims?.email !== "string");
  if (adapter.userinfoUrl && needsUserinfo) {
    const info = await fetchJson(adapter.userinfoUrl, { headers: { Authorization: `Bearer ${accessToken}`, Accept: "application/json" } });
    // For OIDC the userinfo must belong to the same person as the verified ID token.
    if (adapter.kind !== "oidc" || info.sub === claims?.sub) userinfo = info;
  }

  const profile = adapter.toProfile({ claims, userinfo });
  if (!profile || !profile.subject || profile.subject.length > 255) throw new Error("no stable subject");
  return { issuer, profile };
}

/* ---------------- link (signed-in person adds a provider) ---------------- */

async function finishLink(adapter: ProviderAdapter, tx: Tx, who: { issuer: string; profile: ProviderProfile }, ctx: Ctx): Promise<string> {
  const session = await getSession();
  if (!session || !tx.user_id || session.userId !== tx.user_id) return errorRedirect(adapter, "state_invalid", "link");

  const existing = one<{ id: string; user_id: string }>(
    "SELECT id, user_id FROM identities WHERE provider = ? AND issuer = ? AND subject = ?",
    adapter.id,
    who.issuer,
    who.profile.subject,
  );
  if (existing) {
    return existing.user_id === session.userId ? `/account?linked=${adapter.id}` : errorRedirect(adapter, "identity_in_use", "link");
  }
  const t = now();
  try {
    run(
      `INSERT INTO identities (id, user_id, provider, issuer, subject, email_hint, display_hint, linked_at, last_used_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      newId(), session.userId, adapter.id, who.issuer, who.profile.subject, who.profile.email?.slice(0, 254) ?? null, who.profile.displayName?.slice(0, 120) ?? null, t, t,
    );
  } catch {
    return errorRedirect(adapter, "identity_in_use", "link");
  }
  audit("identity_linked", { userId: session.userId, ip: ctx.ip, meta: { provider: adapter.id } });
  return `/account?linked=${adapter.id}`;
}

/* ---------------- recent authentication for a person without a password ---------------- */

async function finishReauth(adapter: ProviderAdapter, tx: Tx, who: { issuer: string; profile: ProviderProfile }, ctx: Ctx): Promise<string> {
  const session = await getSession();
  if (!session || !tx.user_id || session.userId !== tx.user_id) return errorRedirect(adapter, "state_invalid", "reauth");
  // It must be the SAME provider account that is already linked to this person.
  const mine = one<{ id: string }>(
    "SELECT id FROM identities WHERE provider = ? AND issuer = ? AND subject = ? AND user_id = ?",
    adapter.id,
    who.issuer,
    who.profile.subject,
    session.userId,
  );
  if (!mine) return errorRedirect(adapter, "identity_in_use", "reauth");
  markFresh(session.id);
  run("UPDATE identities SET last_used_at = ? WHERE id = ?", now(), mine.id);
  audit("reauth_provider", { userId: session.userId, ip: ctx.ip, meta: { provider: adapter.id } });
  return tx.return_to.startsWith("/account") ? `${tx.return_to.split("?")[0]}?reauth=ok` : "/account?reauth=ok";
}

/* ---------------- sign in / sign up ---------------- */

async function finishSignIn(adapter: ProviderAdapter, tx: Tx, who: { issuer: string; profile: ProviderProfile }, ctx: Ctx): Promise<string> {
  const known = one<{ id: string; user_id: string }>(
    "SELECT id, user_id FROM identities WHERE provider = ? AND issuer = ? AND subject = ?",
    adapter.id,
    who.issuer,
    who.profile.subject,
  );

  if (known) {
    const user = one<{ id: string }>("SELECT id FROM users WHERE id = ? AND status = 'active'", known.user_id);
    if (!user) return errorRedirect(adapter, "provider_error");
    run("UPDATE identities SET last_used_at = ? WHERE id = ?", now(), known.id);
    await destroySession(); // never keep a previous session: a new one is issued at every sign-in
    await createSession({ userId: user.id, method: adapter.id, remember: tx.remember === 1, ip: ctx.ip, userAgent: ctx.userAgent });
    audit("signin_provider", { userId: user.id, ip: ctx.ip, meta: { provider: adapter.id } });
    return tx.return_to;
  }

  // A person we have not seen. The provider's address is only a suggestion.
  const parsed = who.profile.email ? parseEmail(who.profile.email) : null;
  if (!parsed) return errorRedirect(adapter, "no_email");

  // Never attach a provider to an existing account because the provider CLAIMS the same address.
  if (one("SELECT 1 AS x FROM user_emails WHERE address_key = ? AND status = 'active'", parsed.key)) {
    audit("oauth_link_required", { ip: ctx.ip, meta: { provider: adapter.id } });
    return errorRedirect(adapter, "link_required");
  }

  const mode: EmailMode = tx.email_mode === "business" ? "business" : "personal";
  const started = await startEmailJourney({ email: parsed.address, mode, ip: ctx.ip, userAgent: ctx.userAgent });
  if (!started.ok) return errorRedirect(adapter, started.code === "consumer_domain" ? "consumer_domain" : "provider_error");

  const t = now();
  const pendingId = newId();
  run(
    `INSERT INTO pending_identities (id, provider, issuer, subject, email_hint, display_hint, created_at, expires_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    pendingId, adapter.id, who.issuer, who.profile.subject, parsed.address, who.profile.displayName?.slice(0, 120) ?? null, t, t + PENDING_TTL_MS,
  );
  run("UPDATE enrollments SET provider_identity_id = ? WHERE id = ? AND status IN ('pending','verified')", pendingId, started.enrollmentId);
  audit("oauth_signup_started", { ref: started.enrollmentId, ip: ctx.ip, meta: { provider: adapter.id, mode } });

  const q = new URLSearchParams({ verify: "1", enrollment: started.enrollmentId, masked: maskEmail(parsed.address), mode, provider: adapter.id });
  return `/?${q.toString()}`;
}
