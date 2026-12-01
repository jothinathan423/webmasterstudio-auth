import type { AccountInfo, PublicClientApplication } from "@azure/msal-browser";
import { AuthFlowError, buildName, type ProviderResult } from "./types";

/**
 * Microsoft sign-in with MSAL.js (single-page app, authorization code + PKCE,
 * popup). No client secret is involved. MSAL validates the response (state,
 * nonce, ID token claims) and keeps its own token cache in sessionStorage, which
 * is how a page refresh can restore the session silently.
 */

const SCOPES = ["openid", "profile", "email", "User.Read"];

let appPromise: Promise<PublicClientApplication> | null = null;

function getApp(): Promise<PublicClientApplication> {
  const clientId = process.env.NEXT_PUBLIC_MICROSOFT_CLIENT_ID;
  if (!clientId) return Promise.reject(new AuthFlowError("not_configured", "microsoft"));
  if (!appPromise) {
    appPromise = (async () => {
      const { PublicClientApplication } = await import("@azure/msal-browser");
      const tenant = process.env.NEXT_PUBLIC_MICROSOFT_TENANT_ID || "common";
      const app = new PublicClientApplication({
        auth: {
          clientId,
          authority: `https://login.microsoftonline.com/${tenant}`,
          // A tiny page that hands the popup's response back to this window.
          redirectUri: `${window.location.origin}/auth/redirect`,
        },
        cache: { cacheLocation: "sessionStorage" },
      });
      await app.initialize();
      return app;
    })().catch((error) => {
      appPromise = null;
      throw error;
    });
  }
  return appPromise;
}

/** Warm up MSAL ahead of the click. */
export function preloadMicrosoft(): void {
  if (process.env.NEXT_PUBLIC_MICROSOFT_CLIENT_ID) void getApp().catch(() => undefined);
}

function toFlowError(error: unknown): AuthFlowError {
  if (error instanceof AuthFlowError) return error;
  const code = String((error as { errorCode?: string })?.errorCode ?? "");
  if (process.env.NODE_ENV !== "production") console.warn("[microsoft sign-in]", code || error);
  if (code.includes("user_cancelled")) return new AuthFlowError("cancelled", "microsoft");
  if (code.includes("popup_window_error") || code.includes("empty_window_error")) {
    return new AuthFlowError("popup_blocked", "microsoft");
  }
  return new AuthFlowError("failed", "microsoft");
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

async function buildUser(accessToken: string, account: AccountInfo, expiresOn: Date | null): Promise<ProviderResult> {
  const headers = { Authorization: `Bearer ${accessToken}` };
  const meRes = await fetch("https://graph.microsoft.com/v1.0/me", { headers, cache: "no-store" });
  if (!meRes.ok) throw new AuthFlowError("failed", "microsoft", "Microsoft did not return the profile.");
  const me = (await meRes.json()) as {
    id: string;
    displayName?: string;
    mail?: string | null;
    userPrincipalName?: string;
    preferredLanguage?: string | null;
  };

  // The profile photo is optional (many accounts have none).
  let image: string | null = null;
  try {
    const photoRes = await fetch("https://graph.microsoft.com/v1.0/me/photos/96x96/$value", { headers, cache: "no-store" });
    if (photoRes.ok) image = await blobToDataUrl(await photoRes.blob());
  } catch {
    image = null;
  }

  const email = me.mail ?? me.userPrincipalName ?? account.username ?? null;
  return {
    expiresAt: (expiresOn ?? new Date(Date.now() + 3600 * 1000)).getTime(),
    user: {
      id: me.id ?? account.localAccountId,
      name: buildName(me.displayName ?? account.name, null, email),
      email,
      emailVerified: null, // Microsoft does not state whether the address is verified
      image,
      provider: "microsoft",
      username: me.userPrincipalName ?? account.username ?? null,
      locale: me.preferredLanguage ?? null,
      company: null,
      role: null,
      signedInAt: new Date().toISOString(),
      expiresAt: null,
    },
  };
}

/**
 * MSAL marks "a sign-in is running" in sessionStorage. If the page was reloaded
 * or the popup was lost mid-flow the marker stays behind and blocks every later
 * attempt (interaction_in_progress). The person just clicked, so any earlier
 * attempt in this tab is dead: clear the marker.
 */
function clearStaleInteraction(): void {
  try {
    window.sessionStorage.removeItem("msal.interaction.status");
  } catch {
    /* storage unavailable */
  }
}

export async function signInWithMicrosoft(): Promise<ProviderResult> {
  try {
    const app = await getApp();
    clearStaleInteraction();
    const result = await app.loginPopup({ scopes: SCOPES, prompt: "select_account" });
    app.setActiveAccount(result.account);
    return await buildUser(result.accessToken, result.account, result.expiresOn);
  } catch (error) {
    throw toFlowError(error);
  }
}

/** After a refresh: ask MSAL for a fresh token silently, without any popup. */
export async function restoreMicrosoft(): Promise<ProviderResult | null> {
  try {
    const app = await getApp();
    const account = app.getActiveAccount() ?? app.getAllAccounts()[0];
    if (!account) return null;
    const result = await app.acquireTokenSilent({ scopes: SCOPES, account });
    return await buildUser(result.accessToken, result.account, result.expiresOn);
  } catch {
    return null;
  }
}

/** Remove MSAL's cached accounts and tokens from this browser. */
export async function signOutMicrosoft(): Promise<void> {
  try {
    const app = await getApp();
    await app.clearCache();
  } catch {
    /* nothing cached */
  }
}
