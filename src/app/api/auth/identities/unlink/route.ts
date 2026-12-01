import { sessionPost } from "@/server/auth/route";
import { audit } from "@/server/auth/security";
import { all, one, run, tx } from "@/server/db";

/**
 * POST /api/auth/identities/unlink  [csrf] [fresh]
 * A person must always keep at least one way to sign in: a password or another linked provider.
 */
export const POST = sessionPost(
  (body, session, ctx) => {
    const identityId = typeof body.identityId === "string" ? body.identityId.slice(0, 64) : "";
    if (!identityId) return { ok: false, code: "bad_request" };
    const result = tx(() => {
      const target = one<{ id: string; provider: string }>("SELECT id, provider FROM identities WHERE id = ? AND user_id = ?", identityId, session.userId);
      if (!target) return "bad_request" as const;
      const user = one<{ password_hash: string | null }>("SELECT password_hash FROM users WHERE id = ?", session.userId);
      const others = all<{ id: string }>("SELECT id FROM identities WHERE user_id = ? AND id <> ?", session.userId, identityId);
      if (!user?.password_hash && others.length === 0) return "forbidden" as const;
      run("DELETE FROM identities WHERE id = ? AND user_id = ?", identityId, session.userId);
      audit("identity_unlinked", { userId: session.userId, ip: ctx.ip, meta: { provider: target.provider } });
      return "ok" as const;
    });
    return result === "ok" ? { ok: true } : { ok: false, code: result };
  },
  { fresh: true },
);
