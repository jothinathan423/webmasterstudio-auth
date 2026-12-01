/**
 * Discord OAuth2 adapter (IDP-07).
 * Official docs: https://discord.com/developers/docs/topics/oauth2
 */
import type { ProviderAdapter } from "../types";

const nonEmptyString = (value: unknown): string | null =>
  typeof value === "string" && value.length > 0 ? value : null;

export const discordAdapter: ProviderAdapter = {
  id: "discord",
  name: "Discord",
  env: "DISCORD",
  kind: "oauth2",
  authorizeUrl: "https://discord.com/oauth2/authorize",
  tokenUrl: "https://discord.com/api/oauth2/token",
  userinfoUrl: "https://discord.com/api/users/@me",
  scopes: ["identify", "email"],
  clientAuth: "body",
  toProfile: ({ userinfo }) => {
    const subject = nonEmptyString(userinfo?.id);
    if (!subject) return null;
    return {
      subject,
      email: nonEmptyString(userinfo?.email),
      emailVerified: userinfo?.verified === true,
      displayName: nonEmptyString(userinfo?.global_name) ?? nonEmptyString(userinfo?.username),
    };
  },
};
