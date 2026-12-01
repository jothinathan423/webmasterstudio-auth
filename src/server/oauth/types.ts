/**
 * Provider adapter contract (FED-01 / IDP-xx).
 *
 * The OAuth ENGINE (state, PKCE, nonce, token exchange, ID-token signature check, account
 * linking, sessions, error redirects) is owned by Claude and lives in `src/server/oauth/*.ts`
 * and `src/app/api/auth/oauth/**`.
 *
 * An ADAPTER is only data + a pure mapping function for one provider. Adapters live in
 * `src/server/oauth/providers/<id>.ts` and are owned by Antigravity. An adapter must NOT:
 *   - read process.env itself (the engine passes credentials in),
 *   - make network calls, touch the database, set cookies or log tokens/profile data,
 *   - decide whether an address is trusted: it only reports what the provider asserted.
 */

export type ProviderId = "google" | "microsoft" | "gitlab" | "discord";
/** "fake" exists only in development (OAUTH_FAKE=1) so the engine can be tested without a real provider login. */
export type AdapterId = ProviderId | "fake";

/** What the provider asserted about the person. The engine decides what to trust. */
export type ProviderProfile = {
  /** Stable provider-side user id (OIDC `sub`, Discord `id`). Never an email address. */
  subject: string;
  /** Address as the provider returned it, or null if none was shared. */
  email: string | null;
  /**
   * true ONLY if the provider itself states the address is verified
   * (Google `email_verified`, GitLab `email_verified`, Discord `verified`).
   * Microsoft Entra `email`/`preferred_username` are NOT verified claims: use false.
   */
  emailVerified: boolean;
  displayName: string | null;
};

export type ProviderAdapter = {
  id: AdapterId;
  name: string;
  /** Env prefix: credentials are OAUTH_<ENV>_CLIENT_ID and OAUTH_<ENV>_CLIENT_SECRET (e.g. "GOOGLE"). */
  env: string;
  /** "oidc" = ID token is returned and verified against `jwksUri`; "oauth2" = profile comes from `userinfoUrl`. */
  kind: "oidc" | "oauth2";
  authorizeUrl: string;
  tokenUrl: string;
  /** Minimum scopes only (identity + email). No broad or write scopes. */
  scopes: string[];
  /** Where the client secret goes in the token request. */
  clientAuth: "body" | "basic";
  /** OIDC only. */
  jwksUri?: string;
  /** OIDC only: return true if the `iss` claim (and claims such as `tid`) is acceptable. Exact match, no wildcards. */
  isValidIssuer?: (iss: string, claims: Record<string, unknown>) => boolean;
  /** oauth2 (or OIDC fallback): GET with the access token to read the profile. */
  userinfoUrl?: string;
  /** Extra static authorize params, e.g. { prompt: "select_account" }. Must never include state/nonce/PKCE (engine adds those). */
  extraAuthParams?: Record<string, string>;
  /**
   * Map verified ID-token claims and/or the userinfo JSON to a profile.
   * Return null when the response lacks a stable subject.
   */
  toProfile: (input: { claims?: Record<string, unknown>; userinfo?: Record<string, unknown> }) => ProviderProfile | null;
};
