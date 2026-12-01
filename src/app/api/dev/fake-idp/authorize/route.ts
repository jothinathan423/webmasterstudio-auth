import { NextResponse } from "next/server";
import { fakeEnabled, issueCode } from "@/server/oauth/fake";
import { isProd } from "@/server/config";

/**
 * Dev only. Approves automatically. Test hooks: fake_sub, fake_email, fake_verified=1, fake_name, fake_deny=1,
 * fake_nonce (wrong nonce), fake_iss (wrong issuer), fake_aud (wrong audience).
 */
export async function GET(req: Request) {
  if (isProd || !fakeEnabled()) return new NextResponse(null, { status: 404 });
  const q = new URL(req.url).searchParams;
  const redirect = q.get("redirect_uri") ?? "";
  const state = q.get("state") ?? "";
  if (q.get("client_id") !== process.env.OAUTH_FAKE_CLIENT_ID || !redirect) return new NextResponse("bad client", { status: 400 });
  const back = new URL(redirect);
  if (state) back.searchParams.set("state", state);
  if (q.get("fake_deny") === "1") {
    back.searchParams.set("error", "access_denied");
    return NextResponse.redirect(back, 303);
  }
  const claims: Record<string, unknown> = {
    sub: q.get("fake_sub") ?? "fake-user-1",
    email: q.get("fake_email") ?? undefined,
    email_verified: q.get("fake_verified") === "1",
    name: q.get("fake_name") ?? "Fake Person",
  };
  if (q.get("fake_nonce")) claims.__nonce = q.get("fake_nonce");
  if (q.get("fake_iss")) claims.__iss = q.get("fake_iss");
  if (q.get("fake_aud")) claims.__aud = q.get("fake_aud");
  back.searchParams.set(
    "code",
    issueCode({ clientId: q.get("client_id") ?? "", redirectUri: redirect, challenge: q.get("code_challenge") ?? "", nonce: q.get("nonce") ?? "", claims }),
  );
  return NextResponse.redirect(back, 303);
}
