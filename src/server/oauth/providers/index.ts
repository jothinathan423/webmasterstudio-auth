import type { ProviderAdapter, ProviderId } from "../types";
import { discordAdapter } from "./discord";
import { gitlabAdapter } from "./gitlab";
import { googleAdapter } from "./google";
import { microsoftAdapter } from "./microsoft";

export const ADAPTERS: Record<ProviderId, ProviderAdapter> = {
  google: googleAdapter,
  microsoft: microsoftAdapter,
  gitlab: gitlabAdapter,
  discord: discordAdapter,
};
