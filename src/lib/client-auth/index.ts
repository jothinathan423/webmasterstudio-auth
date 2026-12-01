/**
 * Common authentication service for the whole app (frontend only).
 * Each provider lives in its own file; this module is the one place the UI uses.
 */
import { startDiscordSignIn } from "./discord";
import { startGitLabSignIn } from "./gitlab";
import { preloadGoogle, signInWithGoogle, signOutGoogle } from "./google";
import { preloadMicrosoft, restoreMicrosoft, signInWithMicrosoft, signOutMicrosoft } from "./microsoft";
import { signInWithPasswordDemo } from "./password";
import { clearSession, readStoredSession, saveSession } from "./store";
import { AuthFlowError, type ProviderId, type ProviderResult, type SessionUser } from "./types";

export { isValidEmail, AuthFlowError } from "./types";
export type { ProviderId, SessionUser } from "./types";
export { parseSessionRaw, readSessionRaw, subscribeSession } from "./store";

export const signInWithPassword = signInWithPasswordDemo;

/** Warm up the provider libraries so popups open instantly when the button is clicked. */
export function preloadAuth(): void {
  preloadGoogle();
  preloadMicrosoft();
}

/**
 * A sign-in is all-or-nothing. Only a complete profile (with a provider user id)
 * is saved; anything else is a failed sign-in, never a half logged-in state.
 */
function completeSignIn(result: ProviderResult, remember: boolean, provider: ProviderId): void {
  const { user, expiresAt } = result;
  if (!user?.id || !user.name || !Number.isFinite(expiresAt)) {
    throw new AuthFlowError("failed", provider, "The provider returned an incomplete profile.");
  }
  saveSession(user, expiresAt, remember);
}

/**
 * Starts a provider sign-in. Google and Microsoft use a popup and resolve when
 * the person is signed in. Discord and GitLab redirect the whole page and never
 * resolve here (/auth/callback and /auth/gitlab finish them). Failures throw an
 * AuthFlowError, and anything the provider already handed out is released first,
 * so a failed attempt leaves nothing behind.
 */
export async function signInWithProvider(provider: ProviderId, opts?: { remember?: boolean }): Promise<void> {
  const remember = Boolean(opts?.remember);
  switch (provider) {
    case "google":
      try {
        completeSignIn(await signInWithGoogle(), remember, "google");
      } catch (error) {
        signOutGoogle();
        clearSession();
        throw error;
      }
      return;
    case "microsoft":
      try {
        completeSignIn(await signInWithMicrosoft(), remember, "microsoft");
      } catch (error) {
        await signOutMicrosoft();
        clearSession();
        throw error;
      }
      return;
    case "discord":
      await startDiscordSignIn(remember);
      return;
    case "gitlab":
      await startGitLabSignIn(remember);
      return;
    default:
      // Listed on the sign-in card but no flow exists yet: fail honestly, never fake a session.
      throw new AuthFlowError("unsupported", provider);
  }
}

/** The signed-in person, or null when signed out or the session has expired. */
export async function getSessionUser(): Promise<SessionUser | null> {
  const stored = readStoredSession();
  if (!stored) return null;
  if (!stored.expired) return stored.user;

  // Expired. Microsoft can renew silently through MSAL; everything else must sign in again.
  if (stored.user.provider === "microsoft") {
    const renewed = await restoreMicrosoft();
    if (renewed) {
      saveSession(renewed.user, renewed.expiresAt, true);
      return renewed.user;
    }
  }
  clearSession();
  return null;
}

/**
 * Signs out. The local session is removed FIRST and always, so even if the
 * provider cannot be reached (offline, blocked) the person is logged out here.
 * Then the provider's token is released where the provider allows it.
 */
export async function signOutUser(): Promise<void> {
  const stored = readStoredSession();
  clearSession();
  try {
    if (stored?.user.provider === "google") signOutGoogle();
    if (stored?.user.provider === "microsoft") await signOutMicrosoft();
  } catch {
    /* nothing more to release */
  }
}

/** A friendly sentence for a failed sign-in. */
export function describeAuthFlowError(error: unknown): string {
  const names: Partial<Record<ProviderId, string>> = { google: "Google", microsoft: "Microsoft", gitlab: "GitLab", discord: "Discord" };
  if (!(error instanceof AuthFlowError)) return "Sign-in failed. Please try again.";
  const name = names[error.provider] ?? error.provider;
  switch (error.code) {
    case "cancelled":
      return `Sign-in with ${name} was cancelled.`;
    case "popup_blocked":
      return "Your browser blocked the sign-in window. Allow pop-ups for this site and try again.";
    case "not_configured":
      return `Sign-in with ${name} is not set up yet. Add its client ID to .env.local and restart the dev server.`;
    case "unsupported":
      return `${name} sign-in is not available in this frontend-only demo.`;
    default:
      return `Something went wrong while signing in with ${name}. Please try again.`;
  }
}
