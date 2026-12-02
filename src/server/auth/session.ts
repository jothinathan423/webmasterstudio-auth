import { cookies } from "next/headers";
import { all, newId, now, one, run } from "../db";
import { secureCookies, SESSION } from "../config";
import { ipHash, randomToken, safeEqualHex, sha256 } from "./security";

/**
 * OPS-01. A server-controlled session:
 *  - the browser holds only a random token in a Secure (in production), HttpOnly,
 *    SameSite=Lax cookie; the database stores only its SHA-256, so a database
 *    leak does not hand out working sessions
 *  - a NEW token is created at every sign-in and privilege change (rotation)
 *  - idle and absolute limits, longer when "Remember me" is chosen
 *  - sign-out revokes the row, so a signed-out or expired browser is refused
 *  - state-changing requests from a signed-in browser also need the CSRF token
 */

const COOKIE = secureCookies ? "__Host-wms_session" : "wms_session";

export type SessionInfo = {
  id: string;
  userId: string;
  method: string;
  remember: boolean;
  authTime: number;
  csrf: string;
};

type Row = {
  id: string;
  user_id: string;
  method: string;
  remember: number;
  csrf_secret: string;
  auth_time: number;
  last_seen_at: number;
  idle_expires_at: number;
  absolute_expires_at: number;
  revoked_at: number | null;
};

export async function createSession(args: {
  userId: string;
  method: string;
  remember: boolean;
  ip?: string;
  userAgent?: string | null;
}): Promise<SessionInfo> {
  const t = now();
  const token = randomToken(32);
  const id = sha256(token);
  const csrf = randomToken(24);
  const idle = args.remember ? SESSION.rememberIdleMs : SESSION.idleMs;
  const absolute = args.remember ? SESSION.rememberAbsoluteMs : SESSION.absoluteMs;

  run(
    `INSERT INTO sessions (id, user_id, method, remember, csrf_secret, auth_time, created_at, last_seen_at,
       idle_expires_at, absolute_expires_at, ip_hash, user_agent)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id,
    args.userId,
    args.method,
    args.remember ? 1 : 0,
    csrf,
    t,
    t,
    t,
    t + idle,
    t + absolute,
    args.ip ? ipHash(args.ip) : null,
    args.userAgent?.slice(0, 200) ?? null,
  );

  const jar = await cookies();
  jar.set(COOKIE, token, {
    httpOnly: true,
    secure: secureCookies,
    sameSite: "lax",
    path: "/",
    // "Remember me" = a persistent cookie for the approved lifetime only; otherwise a browser-session cookie.
    ...(args.remember ? { maxAge: Math.floor(SESSION.rememberAbsoluteMs / 1000) } : {}),
  });
  return { id, userId: args.userId, method: args.method, remember: args.remember, authTime: t, csrf };
}

export async function getSession(): Promise<SessionInfo | null> {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (!token || token.length < 20) return null;
  const row = one<Row>(
    `SELECT s.id, s.user_id, s.method, s.remember, s.csrf_secret, s.auth_time, s.last_seen_at,
            s.idle_expires_at, s.absolute_expires_at, s.revoked_at
       FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.id = ? AND u.status = 'active'`,
    sha256(token),
  );
  if (!row || row.revoked_at) return null;
  const t = now();
  if (t >= row.idle_expires_at || t >= row.absolute_expires_at) {
    run("UPDATE sessions SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL", t, row.id);
    return null;
  }
  // Slide the idle window (at most once a minute to avoid a write on every request).
  if (t - row.last_seen_at > 60_000) {
    const idle = row.remember ? SESSION.rememberIdleMs : SESSION.idleMs;
    run(
      "UPDATE sessions SET last_seen_at = ?, idle_expires_at = ? WHERE id = ?",
      t,
      Math.min(t + idle, row.absolute_expires_at),
      row.id,
    );
  }
  return {
    id: row.id,
    userId: row.user_id,
    method: row.method,
    remember: row.remember === 1,
    authTime: row.auth_time,
    csrf: row.csrf_secret,
  };
}

/** Sign-out: revoke on the server, then drop the cookie. */
export async function destroySession(): Promise<void> {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (token) run("UPDATE sessions SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL", now(), sha256(token));
  jar.delete(COOKIE);
}

/** Password reset, role changes, offboarding: end every session of a person (optionally keeping one). */
export function revokeUserSessions(userId: string, exceptSessionId?: string): number {
  return run(
    "UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL AND id <> ?",
    now(),
    userId,
    exceptSessionId ?? "",
  );
}

export function activeSessions(userId: string): { id: string; method: string; created_at: number; last_seen_at: number }[] {
  return all(
    "SELECT id, method, created_at, last_seen_at FROM sessions WHERE user_id = ? AND revoked_at IS NULL AND idle_expires_at > ? ORDER BY last_seen_at DESC",
    userId,
    now(),
  );
}

/** The person just proved who they are again (password or their provider): restart the "recent authentication" window. */
export function markFresh(sessionId: string): void {
  run("UPDATE sessions SET auth_time = ? WHERE id = ? AND revoked_at IS NULL", now(), sessionId);
}

/** Recent authentication, needed to link accounts, change recovery methods, manage domains or grant roles (OPS-02). */
export const isFresh = (session: SessionInfo): boolean => now() - session.authTime <= SESSION.freshAuthMs;

/** Authenticated state-changing requests must carry the CSRF token from /api/auth/session. */
export function csrfValid(session: SessionInfo, req: Request): boolean {
  const supplied = req.headers.get("x-csrf-token") ?? "";
  return supplied.length > 10 && safeEqualHex(sha256(supplied), sha256(session.csrf));
}

export const newSessionRef = newId;
