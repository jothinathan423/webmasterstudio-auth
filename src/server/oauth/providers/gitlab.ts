/**
 * GitLab.com OpenID Connect adapter (IDP-13).
 * Official docs: https://docs.gitlab.com/ee/integration/openid_connect_provider.html
 */
import type { ProviderAdapter } from "../types";

const nonEmptyString = (value: unknown): string | null =>
  typeof value === "string" && value.length > 0 ? value : null;

export const gitlabAdapter: ProviderAdapter = {
  id: "gitlab",
  name: "GitLab",
  env: "GITLAB",
  kind: "oidc",
  authorizeUrl: "https://gitlab.com/oauth/authorize",
  tokenUrl: "https://gitlab.com/oauth/token",
  jwksUri: "https://gitlab.com/oauth/discovery/keys",
  userinfoUrl: "https://gitlab.com/oauth/userinfo",
  scopes: ["openid", "email", "profile"],
  clientAuth: "body",
  isValidIssuer: (iss) => iss === "https://gitlab.com",
  toProfile: ({ claims, userinfo }) => {
    const subject = nonEmptyString(claims?.sub) ?? nonEmptyString(userinfo?.sub);
    if (!subject) return null;
    const email = nonEmptyString(claims?.email) ?? nonEmptyString(userinfo?.email);
    const emailVerified = claims?.email_verified === true || userinfo?.email_verified === true;
    const displayName =
      nonEmptyString(claims?.name) ??
      nonEmptyString(userinfo?.name) ??
      nonEmptyString(claims?.nickname) ??
      nonEmptyString(userinfo?.nickname);
    return {
      subject,
      email,
      emailVerified,
      displayName,
    };
  },
};
