import { connection } from "next/server";
import { json } from "@/server/http";
import { ADAPTERS } from "@/server/oauth/providers";
import { isConfigured } from "@/server/oauth/config";

/**
 * Which provider buttons this environment may start (FED-01 feature flags).
 * A provider is listed only when its adapter exists AND its server credentials are set
 * (OAUTH_<NAME>_CLIENT_ID / OAUTH_<NAME>_CLIENT_SECRET). Later this is driven by provider_registry.
 */
export async function GET() {
  await connection(); // read the settings on every request, not once at build time
  return json({
    ok: true,
    providers: Object.values(ADAPTERS)
      .filter(isConfigured)
      .map((a) => ({ id: a.id, name: a.name, featured: true, enabled: true as const })),
  });
}
