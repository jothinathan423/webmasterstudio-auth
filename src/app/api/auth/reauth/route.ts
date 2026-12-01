import { verifyPassword } from "@/server/auth/password";
import { sessionPost } from "@/server/auth/route";
import { audit, ipHash, rateLimit } from "@/server/auth/security";
import { LIMITS } from "@/server/config";
import { one, run, tx } from "@/server/db";

/** Re-enter the password to refresh "recent authentication" (needed for sensitive actions). */
export const POST = sessionPost(async (body, session, ctx) => {
  const limit = tx(() => rateLimit(`reauth:${session.userId}:${ipHash(ctx.ip)}`, LIMITS.signInPerAddress));
  if (!limit.allowed) return { ok: false, code: "rate_limited", retryAfterSeconds: Math.ceil(limit.retryAfterMs / 1000) };
  const row = one<{ password_hash: string | null }>("SELECT password_hash FROM users WHERE id = ?", session.userId);
  const password = typeof body.password === "string" ? body.password.slice(0, 1024) : "";
  if (!row?.password_hash || !(await verifyPassword(row.password_hash, password))) return { ok: false, code: "invalid_credentials" };
  run("UPDATE sessions SET auth_time = ? WHERE id = ?", Date.now(), session.id);
  audit("reauth_ok", { userId: session.userId, ip: ctx.ip });
  return { ok: true };
});
