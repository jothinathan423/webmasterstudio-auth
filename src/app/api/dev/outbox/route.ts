import { isProd } from "@/server/config";
import { json } from "@/server/http";
import { recentMail } from "@/server/mail/outbox";

/** DEV ONLY: read the emails (codes, reset links) the app "sent". Disabled in production. */
export async function GET() {
  if (isProd) return json({ ok: false, code: "not_found" }, 404);
  return json({ ok: true, messages: recentMail(20) });
}
