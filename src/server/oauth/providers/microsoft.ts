/**
 * Microsoft Entra / personal Microsoft account OpenID Connect adapter (IDP-02).
 * Official docs: https://learn.microsoft.com/en-us/entra/identity-platform/v2-protocols-oidc
 */
import type { ProviderAdapter } from "../types";

const GUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const nonEmptyString = (value: unknown): string | null =>
  typeof value === "string" && value.length > 0 ? value : null;

export const microsoftAdapter: ProviderAdapter = {
  id: "microsoft",
  name: "Microsoft",
  env: "MICROSOFT",
  kind: "oidc",
  authorizeUrl: "https://login.microsoftonline.com/common/oauth2/v2.0/authorize",
  tokenUrl: "https://login.microsoftonline.com/common/oauth2/v2.0/token",
  jwksUri: "https://login.microsoftonline.com/common/discovery/v2.0/keys",
  scopes: ["openid", "email", "profile"],
  clientAuth: "body",
  isValidIssuer: (iss, claims) => {
    const tid = nonEmptyString(claims.tid);
    if (!tid || !GUID_RE.test(tid)) return false;
    return iss === `https://login.microsoftonline.com/${tid}/v2.0`;
  },
  toProfile: ({ claims }) => {
    const subject = nonEmptyString(claims?.sub);
    if (!subject) return null;
    const rawEmail = nonEmptyString(claims?.email);
    const preferred = nonEmptyString(claims?.preferred_username);
    const email = rawEmail ?? (preferred && preferred.includes("@") ? preferred : null);
    return {
      subject,
      email,
      // Entra email/preferred_username are mutable contact hints, never verified claims.
      emailVerified: false,
      displayName: nonEmptyString(claims?.name),
    };
  },
};
