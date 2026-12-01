import { checkNewPassword, hashPassword } from "@/server/auth/password";
import { sessionPost } from "@/server/auth/route";
import { audit } from "@/server/auth/security";
import { revokeUserSessions } from "@/server/auth/session";
import { one, run } from "@/server/db";

/** Adds a password to a provider-only account. Needs recent authentication. */
export const POST = sessionPost(
  async (body, session, ctx) => {
    const existing = one<{ password_hash: string | null }>("SELECT password_hash FROM users WHERE id = ?", session.userId);
    if (existing?.password_hash) return { ok: false, code: "bad_request" };
    const password = typeof body.password === "string" ? body.password.slice(0, 1024) : "";
    const check = await checkNewPassword(password);
    if (!check.ok) return { ok: false, code: "weak_password", reason: check.code, message: check.message } as { ok: false; code: string };
    run("UPDATE users SET password_hash = ?, password_set_at = ?, updated_at = ? WHERE id = ?", await hashPassword(password), Date.now(), Date.now(), session.userId);
    revokeUserSessions(session.userId, session.id);
    audit("password_added", { userId: session.userId, ip: ctx.ip });
    return { ok: true };
  },
  { fresh: true },
);
