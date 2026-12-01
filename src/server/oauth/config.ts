import { appUrl, isProd } from "../config";
import { fakeAdapter, fakeEnabled } from "./fake";
import { ADAPTERS } from "./providers";
import type { ProviderAdapter, ProviderId } from "./types";

/** Provider credentials come ONLY from the environment: OAUTH_<ENV>_CLIENT_ID / OAUTH_<ENV>_CLIENT_SECRET. */

export function adapterFor(id: string): ProviderAdapter | null {
  if (id === "fake") return !isProd && fakeEnabled() ? fakeAdapter : null;
  return Object.prototype.hasOwnProperty.call(ADAPTERS, id) ? ADAPTERS[id as ProviderId] : null;
}

export function credentialsFor(adapter: ProviderAdapter): { clientId: string; clientSecret: string } | null {
  const clientId = process.env[`OAUTH_${adapter.env}_CLIENT_ID`]?.trim();
  const clientSecret = process.env[`OAUTH_${adapter.env}_CLIENT_SECRET`]?.trim();
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}

/** A provider is usable only when its adapter exists AND both credentials are set. */
export const isConfigured = (adapter: ProviderAdapter): boolean => credentialsFor(adapter) !== null;

export const redirectUriFor = (adapter: ProviderAdapter): string => `${appUrl()}/api/auth/oauth/${adapter.id}/callback`;
