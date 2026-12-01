import { AuthFlowError, buildName, type ProviderResult } from "./types";

/**
 * Discord sign-in with the OAuth implicit grant, which works from the browser
 * without a client secret. The page is redirected to Discord and comes back to
 * /auth/callback with the access token in the URL fragment. The token is used
 * once to read the profile and is then discarded (never stored).
 *
 * The implicit grant is the least strict OAuth flow, which is acceptable for a
 * display-only demo. A production app should use the code flow with a server.
 */

export const DISCORD_STATE_KEY = "wms.oauth.discord";

export function discordRedirectUri(): string {
  return `${window.location.origin}/auth/callback`;
}

/** Sends the browser to Discord. The returned promise never resolves (the page navigates away). */
export function startDiscordSignIn(remember: boolean): Promise<never> {
  const clientId = process.env.NEXT_PUBLIC_DISCORD_CLIENT_ID;
  if (!clientId) return Promise.reject(new AuthFlowError("not_configured", "discord"));

  const state = crypto.randomUUID();
  try {
    sessionStorage.setItem(DISCORD_STATE_KEY, JSON.stringify({ state, remember }));
  } catch {
    return Promise.reject(new AuthFlowError("failed", "discord"));
  }
  const url = new URL("https://discord.com/oauth2/authorize");
  url.searchParams.set("response_type", "token");
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("scope", "identify email");
  url.searchParams.set("redirect_uri", discordRedirectUri());
  url.searchParams.set("state", state);
  window.location.assign(url.toString());
  return new Promise<never>(() => undefined);
}

/** Called by /auth/callback with the fragment Discord sent back. */
export async function finishDiscordSignIn(
  hash: string,
): Promise<{ result: ProviderResult; remember: boolean }> {
  const params = new URLSearchParams(hash.replace(/^#/, ""));
  if (params.get("error")) {
    throw new AuthFlowError(params.get("error") === "access_denied" ? "cancelled" : "failed", "discord");
  }

  // Check the "state" we created before leaving, so a forged callback is rejected.
  let saved: { state?: string; remember?: boolean } = {};
  try {
    saved = JSON.parse(sessionStorage.getItem(DISCORD_STATE_KEY) ?? "{}");
    sessionStorage.removeItem(DISCORD_STATE_KEY);
  } catch {
    saved = {};
  }
  const token = params.get("access_token");
  if (!token || !saved.state || params.get("state") !== saved.state) {
    throw new AuthFlowError("failed", "discord", "Sign-in response could not be verified.");
  }

  const res = await fetch("https://discord.com/api/users/@me", {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
  });
  if (!res.ok) throw new AuthFlowError("failed", "discord", "Discord did not return the profile.");
  const p = (await res.json()) as {
    id: string;
    username?: string;
    global_name?: string | null;
    email?: string | null;
    verified?: boolean;
    avatar?: string | null;
    locale?: string;
  };

  const email = p.email ?? null;
  const image = p.avatar
    ? `https://cdn.discordapp.com/avatars/${p.id}/${p.avatar}.${p.avatar.startsWith("a_") ? "gif" : "png"}?size=256`
    : null;
  const expiresIn = Number(params.get("expires_in") ?? 3600);
  return {
    remember: Boolean(saved.remember),
    result: {
      expiresAt: Date.now() + expiresIn * 1000,
      user: {
        id: p.id,
        name: buildName(p.global_name, p.username ?? null, email),
        email,
        emailVerified: email ? Boolean(p.verified) : null,
        image,
        provider: "discord",
        username: p.username ?? null,
        locale: p.locale ?? null,
        company: null,
        role: null,
        signedInAt: new Date().toISOString(),
        expiresAt: null,
      },
    },
  };
}
