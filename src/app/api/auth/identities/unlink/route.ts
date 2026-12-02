import { sessionPost } from "@/server/auth/route";
import { audit } from "@/server/auth/security";
import { all, one, run, tx } from "@/server/db";
import { flushOutbox, queueMail } from "@/server/mail/outbox";
import { signInMethodRemovedMail } from "@/server/mail/templates";

const PROVIDER_LABEL: Record<string, string> = { google: "Google", microsoft: "Microsoft", gitlab: "GitLab", discord: "Discord" };
const providerName = (id: string) => PROVIDER_LABEL[id] ?? id.charAt(0).toUpperCase() + id.slice(1);

/**
 * POST /api/auth/identities/unlink  [csrf] [fresh]
 * A person must always keep at least one way to sign in: a password or another linked provider.
 * After a successful unlink a security notice goes to the account's sign-in email address.
 */
export const POST = sessionPost(
  (body, session, ctx) => {
    const identityId = typeof body.identityId === "string" ? body.identityId.slice(0, 64) : "";
    if (!identityId) return { ok: false, code: "bad_request" };
    let removedProvider = "";
    const result = tx(() => {
      const target = one<{ id: string; provider: string }>("SELECT id, provider FROM identities WHERE id = ? AND user_id = ?", identityId, session.userId);
      if (!target) return "bad_request" as const;
      const user = one<{ password_hash: string | null }>("SELECT password_hash FROM users WHERE id = ?", session.userId);
      const others = all<{ id: string }>("SELECT id FROM identities WHERE user_id = ? AND id <> ?", session.userId, identityId);
      if (!user?.password_hash && others.length === 0) return "forbidden" as const;
      run("DELETE FROM identities WHERE id = ? AND user_id = ?", identityId, session.userId);
      audit("identity_unlinked", { userId: session.userId, ip: ctx.ip, meta: { provider: target.provider } });
      removedProvider = target.provider;
      return "ok" as const;
    });
    if (result !== "ok") return { ok: false, code: result };

    // Tell the person (best effort: the unlink has already happened, so a mail problem must not undo or fail it).
    try {
      const to = one<{ address: string }>(
        `SELECT address FROM user_emails
         WHERE user_id = ? AND status = 'active' AND verified_at IS NOT NULL
         ORDER BY is_login DESC, is_recovery DESC, created_at LIMIT 1`,
        session.userId,
      );
      if (to) {
        queueMail({
          kind: "signin_method_removed",
          to: to.address,
          ...signInMethodRemovedMail(to.address, providerName(removedProvider)),
          dedupeKey: `unlink:${identityId}`,
        });
        void flushOutbox().catch(() => undefined);
      }
    } catch {
      /* ignore */
    }
    return { ok: true };
  },
  { fresh: true },
);
