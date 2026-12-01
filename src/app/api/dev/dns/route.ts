import { isProd } from "@/server/config";
import { setDevTxt } from "@/server/auth/orgs";
import { json, readJson, str } from "@/server/http";

/** DEV ONLY: publish a fake DNS TXT record so automated tests can verify a domain without real DNS. */
export async function POST(req: Request) {
  if (isProd) return json({ ok: false, code: "not_found" }, 404);
  const body = await readJson(req);
  const name = str(body?.name, 253);
  const value = str(body?.value, 300);
  if (!name || !value) return json({ ok: false, code: "bad_request" }, 400);
  setDevTxt(name, [value]);
  return json({ ok: true });
}
