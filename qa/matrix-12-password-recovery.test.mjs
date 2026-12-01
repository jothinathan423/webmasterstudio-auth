import test from "node:test";
import assert from "node:assert/strict";
import { HttpClient, codeFor, getOutbox, resetTokenFor, uniqueEmail, uniquePassword } from "./lib/http.mjs";

test("Case 12: Forgot password for known, unknown, or provider-only address", async (t) => {
  await t.test("known and unknown addresses get neutral response; reset is single-use and revokes old sessions", async () => {
    const c = new HttpClient();
    const email = uniqueEmail("case12");
    const pass1 = uniquePassword("first pass");
    const pass2 = uniquePassword("second pass");

    // Create user
    const start = await c.post("/api/auth/email/start", { email, mode: "personal" });
    const code = await codeFor(email);
    const verify = await c.post("/api/auth/email/verify", { enrollmentId: start.data.enrollmentId, code });
    await c.post("/api/auth/signup/complete", {
      enrollmentId: start.data.enrollmentId,
      proof: verify.data.proof,
      password: pass1,
      remember: false,
    });

    // Open an existing session in another browser
    const oldSession = new HttpClient();
    const signInOld = await oldSession.post("/api/auth/signin", { email, password: pass1, remember: false });
    assert.equal(signInOld.data?.ok, true);
    assert.equal((await oldSession.get("/api/auth/session")).data?.authenticated, true);

    // Recovery request for known vs unknown address -> identical neutral public response
    const unknownEmail = uniqueEmail("case12unknown");
    const recKnown = await new HttpClient().post("/api/auth/recovery/request", { email });
    const recUnknown = await new HttpClient().post("/api/auth/recovery/request", { email: unknownEmail });
    assert.equal(recKnown.status, 200);
    assert.equal(recUnknown.status, 200);
    assert.deepEqual(recKnown.data, { ok: true });
    assert.deepEqual(recUnknown.data, { ok: true });

    // Unknown address gets no email; known address gets reset link
    const outbox = await getOutbox();
    assert.equal(outbox.some((m) => m.to === unknownEmail), false);
    const token = await resetTokenFor(email);
    assert.ok(token, "Expected password_reset token for known address");

    // Weak password refused without consuming token
    const weakReset = await new HttpClient().post("/api/auth/recovery/reset", { token, password: "short" });
    assert.equal(weakReset.status, 422);
    assert.equal(weakReset.data?.code, "weak_password");

    // Valid reset succeeds, does NOT sign in, revokes old session
    const resetBrowser = new HttpClient();
    const resetOk = await resetBrowser.post("/api/auth/recovery/reset", { token, password: pass2 });
    assert.equal(resetOk.status, 200);
    assert.equal(resetOk.data?.ok, true);
    assert.equal((await resetBrowser.get("/api/auth/session")).data?.authenticated, false);
    assert.equal((await oldSession.get("/api/auth/session")).data?.authenticated, false);

    // Reset token is single-use
    const reuse = await resetBrowser.post("/api/auth/recovery/reset", { token, password: pass2 + "x" });
    assert.equal(reuse.status, 400);
    assert.equal(reuse.data?.code, "invalid_token");

    // Old password fails, new password works
    const oldPw = await new HttpClient().post("/api/auth/signin", { email, password: pass1, remember: false });
    assert.equal(oldPw.status, 401);
    const newPw = await new HttpClient().post("/api/auth/signin", { email, password: pass2, remember: false });
    assert.equal(newPw.status, 200);
    assert.equal(newPw.data?.ok, true);
  });

  await t.test("provider-only address receives provider guidance instead of reset link", async (t2) => {
    t2.skip("needs /api/auth/oauth/* (PLANNED) to create a provider-only account");
  });
});
