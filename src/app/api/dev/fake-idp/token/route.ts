import { NextResponse } from "next/server";
import { fakeEnabled, redeem } from "@/server/oauth/fake";
import { isProd } from "@/server/config";

export async function POST(req: Request) {
  if (isProd || !fakeEnabled()) return new NextResponse(null, { status: 404 });
  const f = new URLSearchParams(await req.text());
  const out = await redeem({
    code: f.get("code") ?? "",
    clientId: f.get("client_id") ?? "",
    clientSecret: f.get("client_secret") ?? "",
    redirectUri: f.get("redirect_uri") ?? "",
    verifier: f.get("code_verifier") ?? "",
  });
  return out ? NextResponse.json(out) : NextResponse.json({ error: "invalid_grant" }, { status: 400 });
}
