import { AuthFlowError, buildName, type ProviderResult } from "./types";

/**
 * Google sign-in with Google Identity Services (token model, popup).
 * No client secret is involved. The access token stays in memory only and is
 * used once to ask Google for the profile. Google itself validates the token
 * when it answers, so we never trust a locally decoded token.
 */

type TokenResponse = { access_token?: string; expires_in?: number; error?: string };
type TokenClient = { requestAccessToken: (overrides?: { prompt?: string }) => void };
type GoogleOAuth2 = {
  initTokenClient: (config: {
    client_id: string;
    scope: string;
    callback: (response: TokenResponse) => void;
    error_callback?: (error: { type: string }) => void;
  }) => TokenClient;
  revoke: (token: string, done?: () => void) => void;
};

declare global {
  interface Window {
    google?: { accounts?: { oauth2?: GoogleOAuth2 } };
  }
}

const GSI_SRC = "https://accounts.google.com/gsi/client";
let scriptPromise: Promise<void> | null = null;
let accessToken: string | null = null;

function loadScript(): Promise<void> {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  if (scriptPromise) return scriptPromise;
  scriptPromise = new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = GSI_SRC;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => {
      scriptPromise = null;
      reject(new AuthFlowError("failed", "google", "Could not load Google sign-in."));
    };
    document.head.appendChild(script);
  });
  return scriptPromise;
}

/** Load the Google script ahead of the click so the popup opens instantly. */
export function preloadGoogle(): void {
  if (process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID) void loadScript().catch(() => undefined);
}

export async function signInWithGoogle(): Promise<ProviderResult> {
  const clientId = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;
  if (!clientId) throw new AuthFlowError("not_configured", "google");
  await loadScript();
  const oauth2 = window.google?.accounts?.oauth2;
  if (!oauth2) throw new AuthFlowError("failed", "google");

  const token = await new Promise<TokenResponse>((resolve, reject) => {
    const client = oauth2.initTokenClient({
      client_id: clientId,
      scope: "openid email profile",
      callback: (response) => {
        if (response.error || !response.access_token) {
          reject(new AuthFlowError(response.error === "access_denied" ? "cancelled" : "failed", "google"));
        } else {
          resolve(response);
        }
      },
      error_callback: (error) => {
        if (error.type === "popup_closed") reject(new AuthFlowError("cancelled", "google"));
        else if (error.type === "popup_failed_to_open") reject(new AuthFlowError("popup_blocked", "google"));
        else reject(new AuthFlowError("failed", "google"));
      },
    });
    client.requestAccessToken({ prompt: "select_account" });
  });

  accessToken = token.access_token ?? null;
  const res = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", {
    headers: { Authorization: `Bearer ${accessToken}` },
    cache: "no-store",
  });
  if (!res.ok) throw new AuthFlowError("failed", "google", "Google did not return the profile.");
  const p = (await res.json()) as {
    sub: string;
    name?: string;
    email?: string;
    email_verified?: boolean;
    picture?: string;
    locale?: string;
  };
  const email = p.email ?? null;
  return {
    expiresAt: Date.now() + (token.expires_in ?? 3600) * 1000,
    user: {
      id: p.sub,
      name: buildName(p.name, null, email),
      email,
      emailVerified: email ? Boolean(p.email_verified) : null,
      image: p.picture ?? null,
      provider: "google",
      username: null,
      locale: p.locale ?? null,
      company: null,
      role: null,
      signedInAt: new Date().toISOString(),
      expiresAt: null,
    },
  };
}

/** Tell Google to drop the token we hold, then forget it. */
export function signOutGoogle(): void {
  const token = accessToken;
  accessToken = null;
  if (token) window.google?.accounts?.oauth2?.revoke(token);
}
