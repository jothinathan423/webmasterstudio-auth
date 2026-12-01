/**
 * Google OpenID Connect adapter (IDP-01).
 * Official docs: https://developers.google.com/identity/openid-connect/openid-connect
 */
import type { ProviderAdapter } from "../types";

const nonEmptyString = (value: unknown): string | null =>
  typeof value === "string" && value.length > 0 ? value : null;

export const googleAdapter: ProviderAdapter = {
  id: "google",
  name: "Google",
  env: "GOOGLE",
  kind: "oidc",
  authorizeUrl: "https://accounts.google.com/o/oauth2/v2/auth",
  tokenUrl: "https://oauth2.googleapis.com/token",
  jwksUri: "https://www.googleapis.com/oauth2/v3/certs",
  scopes: ["openid", "email", "profile"],
  clientAuth: "body",
  isValidIssuer: (iss) => iss === "https://accounts.google.com" || iss === "accounts.google.com",
  toProfile: ({ claims }) => {
    const subject = nonEmptyString(claims?.sub);
    if (!subject) return null;
    return {
      subject,
      email: nonEmptyString(claims?.email),
      emailVerified: claims?.email_verified === true,
      displayName: nonEmptyString(claims?.name),
    };
  },
};
