import { NextResponse } from "next/server";
import { fakeEnabled, jwks } from "@/server/oauth/fake";
import { isProd } from "@/server/config";

export async function GET() {
  if (isProd || !fakeEnabled()) return new NextResponse(null, { status: 404 });
  return NextResponse.json(await jwks());
}
