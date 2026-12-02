import crypto from "node:crypto";
import { cookies } from "next/headers";
import { secureCookies } from "../config";
import { hmac, ipHash, rateLimit, safeEqualHex } from "./security";
import { burnPasswordCheck, verifyPassword } from "./password";

/**
 * Operator sign-in for our onboarding team (BIZ-01). One account, set in the server settings:
 *   OPERATOR_USERNAME            the user name
 *   OPERATOR_PASSWORD_HASH_B64   Argon2id hash of the password, base64 encoded (the password itself is never stored)
 * Set both with:  node deploy\set-operator-password.mjs <username> <password>
 *
 * A successful sign-in sets a signed, HttpOnly, SameSite=Strict cookie that is valid for one hour.
 * Failed attempts are rate limited per source and per user name.
 */

const COOKIE = secureCookies ? "__Host-wms_operator" : "wms_operator";
const SESSION_MS = 60 * 60_000;

function config(): { username: string; hash: string } | null {
  const username = process.env.OPERATOR_USERNAME?.trim();
  const b64 = process.env.OPERATOR_PASSWORD_HASH_B64?.trim();
  if (!username || !b64) return null;
  const hash = Buffer.from(b64, "base64").toString("utf8");
  return hash.startsWith("$argon2") ? { username, hash } : null;
}

export const operatorConfigured = (): boolean => config() !== null;

const sameText = (a: string, b: string): boolean => {
  const x = crypto.createHash("sha256").update(a).digest();
  const y = crypto.createHash("sha256").update(b).digest();
  return crypto.timingSafeEqual(x, y);
};

export type LoginResult = { ok: true } | { ok: false; code: "invalid_credentials" | "rate_limited" | "not_found"; retryAfterSeconds?: number };

export async function operatorLogin(usernameInput: string, passwordInput: string, ip: string): Promise<LoginResult> {
  const cfg = config();
  if (!cfg) return { ok: false, code: "not_found" };

  const bySource = rateLimit(`ops:login:src:${ipHash(ip)}`, { limit: 8, windowMs: 15 * 60_000 });
  const byUser = rateLimit(`ops:login:user`, { limit: 30, windowMs: 15 * 60_000 });
  const blocked = !bySource.allowed ? bySource : !byUser.allowed ? byUser : null;
  if (blocked) return { ok: false, code: "rate_limited", retryAfterSeconds: Math.ceil(blocked.retryAfterMs / 1000) };

  const userOk = sameText(usernameInput.trim(), cfg.username);
  // Always do the Argon2 work so a wrong user name takes as long as a wrong password.
  const passOk = await verifyPassword(cfg.hash, passwordInput);
  if (!userOk || !passOk) {
    if (!userOk && !passOk) await burnPasswordCheck(passwordInput).catch(() => undefined);
    return { ok: false, code: "invalid_credentials" };
  }

  const expires = Date.now() + SESSION_MS;
  const jar = await cookies();
  jar.set(COOKIE, `${expires}.${hmac(`operator|${expires}`)}`, {
    httpOnly: true,
    secure: secureCookies,
    sameSite: "strict",
    path: "/",
    maxAge: Math.floor(SESSION_MS / 1000),
  });
  return { ok: true };
}

export async function operatorSignedIn(): Promise<boolean> {
  if (!config()) return false;
  const jar = await cookies();
  const value = jar.get(COOKIE)?.value ?? "";
  const dot = value.indexOf(".");
  if (dot < 1) return false;
  const expires = Number(value.slice(0, dot));
  const sig = value.slice(dot + 1);
  if (!Number.isFinite(expires) || expires <= Date.now() || !/^[0-9a-f]{64}$/.test(sig)) return false;
  return safeEqualHex(sig, hmac(`operator|${expires}`));
}

export async function operatorLogout(): Promise<void> {
  const jar = await cookies();
  jar.set(COOKIE, "", { httpOnly: true, secure: secureCookies, sameSite: "strict", path: "/", maxAge: 0 });
}
