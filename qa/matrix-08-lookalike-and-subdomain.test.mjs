import test from "node:test";
import assert from "node:assert/strict";
import { HttpClient, codeFor, uniqueEmail } from "./lib/http.mjs";

test("Case 08: Similar spelling, extra suffix, or unapproved subdomain", async (t) => {
  t.skip("needs /api/orgs/** (PLANNED) to register and verify parent company domain");
  return;

  // Planned assertions once /api/orgs/** is LIVE:
  const subEmail = uniqueEmail("user", "sub.verified-company.example");
  const c = new HttpClient();
  const start = await c.post("/api/auth/email/start", { email: subEmail, mode: "business" });
  assert.equal(start.status, 200);
  const code = await codeFor(subEmail);
  const verify = await c.post("/api/auth/email/verify", { enrollmentId: start.data.enrollmentId, code });
  assert.equal(verify.data?.ok, true);
  assert.equal(verify.data?.company?.state, "no_match");
});
