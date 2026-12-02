import { connection } from "next/server";
import { operatorConfigured, operatorSignedIn } from "@/server/auth/operator";
import { json } from "@/server/http";

/** Is the operator signed in, and is operator sign-in switched on at all? */
export async function GET() {
  await connection(); // read the cookie on every request
  return json({ ok: true, configured: operatorConfigured(), signedIn: await operatorSignedIn() });
}
