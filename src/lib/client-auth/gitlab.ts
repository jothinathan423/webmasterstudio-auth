import { AuthFlowError, buildName, type ProviderResult } from "./types";

/**
 * GitLab sign-in with the OAuth authorization code flow + PKCE. This is the
 * flow GitLab recommends for single-page apps: the browser proves it started the
 * sign-in with a one-time code verifier, so NO client secret is needed.
 *
 *  1. startGitLabSignIn: create verifier + challenge + state, redirect to GitLab.
 *  2. GitLab redirects back to /auth/gitlab?code=...&state=...
 *  3. finishGitLabSignIn: check state, swap the code (+ verifier) for a token,
 *     read the profile from GitLab's OIDC userinfo endpoint, drop the token.
 *
 * Works with gitlab.com out of the box. For a self-managed GitLab set
 * NEXT_PUBLIC_GITLAB_URL. The application in GitLab must be created with the
 * "Confidential" box UNCHECKED.
 */

export const GITLAB_STATE_KEY = "wms.oauth.gitlab";

type Saved = { state?: string; verifier?: string; remember?: boolean };

function baseUrl(): string {
  return (process.env.NEXT_PUBLIC_GITLAB_URL || "https://gitlab.com").replace(/\/+$/, "");
}

export function gitlabRedirectUri(): string {
  return `${window.location.origin}/auth/gitlab`;
}

function base64Url(bytes: Uint8Array): string {
  let binary = "";
  bytes.forEach((b) => (binary += String.fromCharCode(b)));
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function randomString(byteLength: number): string {
  return base64Url(crypto.getRandomValues(new Uint8Array(byteLength)));
}

/** Sends the browser to GitLab. The returned promise never resolves (the page navigates away). */
export async function startGitLabSignIn(remember: boolean): Promise<never> {
  const clientId = process.env.NEXT_PUBLIC_GITLAB_CLIENT_ID;
  if (!clientId) throw new AuthFlowError("not_configured", "gitlab");
  if (!window.crypto?.subtle) throw new AuthFlowError("failed", "gitlab", "This browser cannot create a secure sign-in request.");

  const state = randomString(24);
  const verifier = randomString(48);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  const challenge = base64Url(new Uint8Array(digest));

  try {
    sessionStorage.setItem(GITLAB_STATE_KEY, JSON.stringify({ state, verifier, remember } satisfies Saved));
  } catch {
    throw new AuthFlowError("failed", "gitlab");
  }

  const url = new URL(`${baseUrl()}/oauth/authorize`);
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("redirect_uri", gitlabRedirectUri());
  url.searchParams.set("response_type", "code");
  url.searchParams.set("state", state);
  url.searchParams.set("scope", "openid profile email");
  url.searchParams.set("code_challenge", challenge);
  url.searchParams.set("code_challenge_method", "S256");
  window.location.assign(url.toString());
  return new Promise<never>(() => undefined);
}

/** Called by /auth/gitlab with the query string GitLab sent back. */
export async function finishGitLabSignIn(search: string): Promise<{ result: ProviderResult; remember: boolean }> {
  const params = new URLSearchParams(search);
  let saved: Saved = {};
  try {
    saved = JSON.parse(sessionStorage.getItem(GITLAB_STATE_KEY) ?? "{}") as Saved;
    // One attempt per saved request: a replayed or stale callback must fail.
    sessionStorage.removeItem(GITLAB_STATE_KEY);
  } catch {
    saved = {};
  }

  if (params.get("error")) {
    throw new AuthFlowError(params.get("error") === "access_denied" ? "cancelled" : "failed", "gitlab");
  }
  const code = params.get("code");
  if (!code || !saved.state || !saved.verifier || params.get("state") !== saved.state) {
    throw new AuthFlowError("failed", "gitlab", "Sign-in response could not be verified.");
  }
  const clientId = process.env.NEXT_PUBLIC_GITLAB_CLIENT_ID;
  if (!clientId) throw new AuthFlowError("not_configured", "gitlab");

  const tokenRes = await fetch(`${baseUrl()}/oauth/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      code,
      grant_type: "authorization_code",
      redirect_uri: gitlabRedirectUri(),
      code_verifier: saved.verifier,
    }),
    cache: "no-store",
  });
  if (!tokenRes.ok) throw new AuthFlowError("failed", "gitlab", "GitLab did not accept the sign-in.");
  const token = (await tokenRes.json()) as { access_token?: string; expires_in?: number };
  if (!token.access_token) throw new AuthFlowError("failed", "gitlab");

  const res = await fetch(`${baseUrl()}/oauth/userinfo`, {
    headers: { Authorization: `Bearer ${token.access_token}` },
    cache: "no-store",
  });
  if (!res.ok) throw new AuthFlowError("failed", "gitlab", "GitLab did not return the profile.");
  const p = (await res.json()) as {
    sub?: string;
    name?: string;
    nickname?: string;
    preferred_username?: string;
    email?: string;
    email_verified?: boolean;
    picture?: string;
  };
  if (!p.sub) throw new AuthFlowError("failed", "gitlab", "GitLab returned an incomplete profile.");

  const email = p.email ?? null;
  const username = p.nickname ?? p.preferred_username ?? null;
  return {
    remember: Boolean(saved.remember),
    result: {
      expiresAt: Date.now() + (token.expires_in ?? 7200) * 1000,
      user: {
        id: String(p.sub),
        name: buildName(p.name, username, email),
        email,
        emailVerified: email ? Boolean(p.email_verified) : null,
        image: p.picture ?? null,
        provider: "gitlab",
        username,
        locale: null,
        company: null,
        role: null,
        signedInAt: new Date().toISOString(),
        expiresAt: null,
      },
    },
  };
}
