import test from "node:test";
import assert from "node:assert/strict";
import { HttpClient, codeFor, uniqueEmail, uniquePassword } from "./lib/http.mjs";

test("Case 06: Valid work inbox on an unregistered company domain", async () => {
  const c = new HttpClient();
  const domain = "acme-corp.example";
  const workEmail = uniqueEmail("case06", domain);
  const password = uniquePassword();

  const start = await c.post("/api/auth/email/start", { email: workEmail, mode: "business" });
  assert.equal(start.status, 200);
  assert.equal(start.data?.ok, true);

  const code = await codeFor(workEmail);
  assert.ok(code && /^\d{6}$/.test(code));

  const verify = await c.post("/api/auth/email/verify", {
    enrollmentId: start.data.enrollmentId,
    code,
  });
  assert.equal(verify.status, 200);
  assert.equal(verify.data?.ok, true);
  assert.equal(verify.data?.verifiedAs, "work_email");
  assert.deepEqual(verify.data?.company, { state: "domain_not_registered", domain });

  // Complete signup and confirm server enforces no company access
  const complete = await c.post("/api/auth/signup/complete", {
    enrollmentId: start.data.enrollmentId,
    proof: verify.data.proof,
    password,
    remember: false,
  });
  assert.equal(complete.status, 200);
  assert.equal(complete.data?.ok, true);

  const sess = await c.get("/api/auth/session");
  assert.equal(sess.data?.authenticated, true);
  assert.equal(sess.data?.user?.emails?.[0]?.purpose, "work");
  assert.ok(sess.data?.user?.emails?.[0]?.verifiedAt > 0);
  assert.deepEqual(sess.data?.user?.memberships, []);
});
