import test from "node:test";
import assert from "node:assert/strict";
import { HttpClient, codeFor, uniqueEmail, uniquePassword } from "./lib/http.mjs";

test("Case 01: Personal signup with a valid code, then a later sign-in", async () => {
  const c = new HttpClient();
  const email = uniqueEmail("Case01.Mixed");
  const password = uniquePassword();

  // Initial state: unauthenticated
  const initialSess = await c.get("/api/auth/session");
  assert.equal(initialSess.data?.authenticated, false);

  // Start personal signup
  const start = await c.post("/api/auth/email/start", { email, mode: "personal" });
  assert.equal(start.status, 200);
  assert.equal(start.data?.ok, true);
  assert.ok(start.data.enrollmentId);
  assert.match(start.data.maskedEmail, /•••/);

  const code = await codeFor(email);
  assert.ok(code && /^\d{6}$/.test(code), "Expected 6-digit code in dev outbox");

  // Verify code -> visible label verifiedAs = "email"
  const verify = await c.post("/api/auth/email/verify", {
    enrollmentId: start.data.enrollmentId,
    code,
  });
  assert.equal(verify.status, 200);
  assert.equal(verify.data?.ok, true);
  assert.equal(verify.data?.verifiedAs, "email");
  assert.ok(verify.data?.proof);

  // Complete signup with >=15 char passphrase
  const complete = await c.post("/api/auth/signup/complete", {
    enrollmentId: start.data.enrollmentId,
    proof: verify.data.proof,
    password,
    remember: true,
  });
  assert.equal(complete.status, 200);
  assert.equal(complete.data?.ok, true);

  // Proof is single-use
  const reuseProof = await c.post("/api/auth/signup/complete", {
    enrollmentId: start.data.enrollmentId,
    proof: verify.data.proof,
    password,
    remember: false,
  });
  assert.equal(reuseProof.data?.ok, false);

  // Verify server state & permissions
  const sess1 = await c.get("/api/auth/session");
  assert.equal(sess1.data?.authenticated, true);
  assert.equal(sess1.data?.user?.hasPassword, true);
  assert.equal(sess1.data?.user?.emails?.[0]?.address, email);
  assert.equal(sess1.data?.user?.emails?.[0]?.purpose, "personal");
  assert.ok(sess1.data?.user?.emails?.[0]?.verifiedAt > 0);
  assert.deepEqual(sess1.data?.user?.memberships, []);

  // Sign out
  const out = await c.post("/api/auth/signout", {}, { headers: { "x-csrf-token": sess1.data.csrf } });
  assert.equal(out.status, 200);
  assert.equal((await c.get("/api/auth/session")).data?.authenticated, false);

  // Later sign-in uses the password (no repeat code), domain case-insensitive, local-part case-sensitive
  const domainUpper = email.replace("@example.com", "@EXAMPLE.COM");
  const signInOk = await c.post("/api/auth/signin", { email: domainUpper, password, remember: false });
  assert.equal(signInOk.status, 200);
  assert.equal(signInOk.data?.ok, true);

  const localLower = email.replace("Case01", "case01");
  const signInLocalDiff = await new HttpClient().post("/api/auth/signin", { email: localLower, password, remember: false });
  assert.equal(signInLocalDiff.status, 401);
  assert.equal(signInLocalDiff.data?.code, "invalid_credentials");
});
