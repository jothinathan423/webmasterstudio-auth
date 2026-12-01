import test from "node:test";
import assert from "node:assert/strict";
import { HttpClient, codeFor, uniqueEmail, uniquePassword } from "./lib/http.mjs";

test("Case 11: Two browser tabs, interrupted connectivity or delayed callback", async (t) => {
  await t.test("two concurrent signup/complete tabs create at most one user", async () => {
    const c = new HttpClient();
    const email = uniqueEmail("case11");
    const password = uniquePassword();

    const start = await c.post("/api/auth/email/start", { email, mode: "personal" });
    assert.equal(start.status, 200);
    const code = await codeFor(email);
    const verify = await c.post("/api/auth/email/verify", { enrollmentId: start.data.enrollmentId, code });
    assert.equal(verify.status, 200);

    const [tab1, tab2] = await Promise.all([
      new HttpClient().post("/api/auth/signup/complete", {
        enrollmentId: start.data.enrollmentId,
        proof: verify.data.proof,
        password,
        remember: false,
      }),
      new HttpClient().post("/api/auth/signup/complete", {
        enrollmentId: start.data.enrollmentId,
        proof: verify.data.proof,
        password,
        remember: false,
      }),
    ]);

    const wins = [tab1, tab2].filter((r) => r.data?.ok === true);
    assert.equal(wins.length, 1, `Expected exactly 1 signup completion, got ${wins.length}`);
    const loser = [tab1, tab2].find((r) => r.data?.ok !== true);
    assert.equal(loser.data?.ok, false);
  });

  await t.test("OAuth callback replay / delayed callback creates at most one link or membership", async (t2) => {
    t2.skip("needs /api/auth/oauth/* and /api/invitations/accept (PLANNED)");
  });
});
