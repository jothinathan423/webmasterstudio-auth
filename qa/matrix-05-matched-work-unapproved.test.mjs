import test from "node:test";
import assert from "node:assert/strict";
import { HttpClient, codeFor, uniqueEmail, uniquePassword } from "./lib/http.mjs";

test("Case 05: Matched work inbox + verified domain, no approved membership", async (t) => {
  t.skip("needs /api/orgs/** (PLANNED) to create organization and verify its domain");
  return;

  // Planned assertions once /api/orgs/** is LIVE:
  const c = new HttpClient();
  const domain = `verified-${Date.now()}.example`;
  const workEmail = uniqueEmail("employee", domain);
  const start = await c.post("/api/auth/email/start", { email: workEmail, mode: "business" });
  assert.equal(start.status, 200);
  const code = await codeFor(workEmail);
  const verify = await c.post("/api/auth/email/verify", { enrollmentId: start.data.enrollmentId, code });
  assert.equal(verify.data?.ok, true);
  assert.equal(verify.data?.verifiedAs, "work_email");
  assert.equal(verify.data?.company?.state, "awaiting_approval");

  const complete = await c.post("/api/auth/signup/complete", {
    enrollmentId: start.data.enrollmentId,
    proof: verify.data.proof,
    password: uniquePassword(),
    remember: false,
  });
  assert.equal(complete.data?.ok, true);
  const sess = await c.get("/api/auth/session");
  assert.equal(sess.data?.user?.memberships?.[0]?.status, "pending");
  // Confirm company endpoints refuse access (403) while membership is pending.
});
