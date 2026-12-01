/** Providers with a working sign-in flow in this frontend. */
export type ConnectedProviderId = "google" | "microsoft" | "gitlab" | "discord";

/** Every provider shown on the sign-in card. Ones outside ConnectedProviderId have no flow yet. */
export type ProviderId =
  | ConnectedProviderId
  | "apple"
  | "x"
  | "linkedin"
  | "github"
  | "facebook"
  | "slack"
  | "zoom"
  | "figma"
  | "notion"
  | "bitbucket"
  | "spotify"
  | "twitch"
  | "kakao"
  | "amazon"
  | "line";

/** What the UI shows about the signed-in person (display data only, never tokens). */
export type SessionUser = {
  /** Provider-specific user id (Google "sub", Microsoft object id, Discord id, ...) */
  id: string;
  name: string;
  email: string | null;
  /** null when the provider does not say whether the email is verified */
  emailVerified: boolean | null;
  /** Avatar URL or data URL */
  image: string | null;
  provider: ConnectedProviderId | "password";
  username: string | null;
  locale: string | null;
  company: string | null;
  role: string | null;
  /** ISO dates */
  signedInAt: string;
  expiresAt: string | null;
};

export type AuthErrorCode = "cancelled" | "popup_blocked" | "not_configured" | "unsupported" | "failed";

/** A sign-in problem the UI can explain to the user. */
export class AuthFlowError extends Error {
  readonly code: AuthErrorCode;
  readonly provider: ProviderId;
  constructor(code: AuthErrorCode, provider: ProviderId, message?: string) {
    super(message ?? code);
    this.name = "AuthFlowError";
    this.code = code;
    this.provider = provider;
  }
}

export function isValidEmail(input: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(input.trim());
}

/** Domain part is case-insensitive, the local part is kept exactly as typed. */
export function normalizeEmail(input: string): string {
  const value = input.trim();
  const at = value.lastIndexOf("@");
  if (at < 0) return value;
  return `${value.slice(0, at)}@${value.slice(at + 1).toLowerCase()}`;
}

/** Result of a provider sign-in: the profile and when the provider's token stops being valid. */
export type ProviderResult = { user: SessionUser; expiresAt: number };

export function buildName(name: string | null | undefined, username: string | null, email: string | null): string {
  const trimmed = name?.trim();
  if (trimmed) return trimmed;
  if (username) return username;
  if (email && email.includes("@")) return email.split("@")[0];
  return "User";
}
