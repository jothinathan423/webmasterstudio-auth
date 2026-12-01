import test from "node:test";
import assert from "node:assert/strict";
import { HttpClient, codeFor, randomIp, uniqueEmail, uniquePassword } from "./lib/http.mjs";

test("Protections: non-JSON POST, foreign Origin, CSRF, neutral sign-in, rate limit, cookie flags, no secret leaks", async (t) => {
  await t.test("non-JSON POST is refused with 415", async () => {
    const c = new HttpClient();
    const res = await c.call("POST", "/api/auth/signin", "x", {
      headers: { "Content-Type": "text/plain" },
    });
    assert.equal(res.status, 415);
    assert.equal(res.data?.ok, false);
    assert.equal(res.data?.code, "bad_request");
  });

  await t.test("foreign Origin POST is refused with 403", async () => {
    const c = new HttpClient({ origin: "https://evil.example" });
    const res = await c.post("/api/auth/signin", {
      email: "a@example.com",
      password: "some long password 123",
      remember: false,
    });
    assert.equal(res.status, 403);
    assert.equal(res.data?.ok, false);
    assert.equal(res.data?.code, "forbidden");
  });

  await t.test("sign-in answer is identical for wrong password and unknown account", async () => {
    const c = new HttpClient();
    const email = uniqueEmail("prot");
    const pass = uniquePassword();

    const start = await c.post("/api/auth/email/start", { email, mode: "personal" });
    assert.equal(start.status, 200);
    const code = await codeFor(email);
    assert.ok(code);
    const verify = await c.post("/api/auth/email/verify", { enrollmentId: start.data.enrollmentId, code });
    assert.equal(verify.status, 200);
    const complete = await c.post("/api/auth/signup/complete", {
      enrollmentId: start.data.enrollmentId,
      proof: verify.data.proof,
      password: pass,
      remember: false,
    });
    assert.equal(complete.status, 200);

    // Check cookie flags on wms_session
    const cookieMeta = c.cookieFlags.get("wms_session");
    assert.ok(cookieMeta, "wms_session cookie should be set");
    assert.match(cookieMeta.raw, /HttpOnly/i);
    assert.match(cookieMeta.raw, /SameSite=Lax/i);

    // Check session has no password hash or code
    const sess = await c.get("/api/auth/session");
    assert.equal(sess.status, 200);
    assert.equal(sess.data?.authenticated, true);
    const serialized = JSON.stringify(sess.data);
    assert.ok(!serialized.includes("argon2"), "session must not leak password hash");
    assert.ok(!serialized.includes(pass), "session must not leak password");
    assert.ok(!serialized.includes(code), "session must not leak verification code");

    // Signout without CSRF is refused (403), with CSRF succeeds (200)
    const noCsrf = await c.post("/api/auth/signout", {});
    assert.equal(noCsrf.status, 403);
    const withCsrf = await c.post("/api/auth/signout", {}, { headers: { "x-csrf-token": sess.data.csrf } });
    assert.equal(withCsrf.status, 200);
    assert.equal(withCsrf.data?.ok, true);

    // Wrong password vs unknown account
    const wrongPw = await c.post("/api/auth/signin", { email, password: "wrong password wrong password", remember: false });
    const unknownAcc = await c.post("/api/auth/signin", { email: uniqueEmail("unknown"), password: "wrong password wrong password", remember: false });
    assert.equal(wrongPw.status, 401);
    assert.equal(unknownAcc.status, 401);
    assert.deepEqual(wrongPw.data, unknownAcc.data);
    assert.equal(wrongPw.data?.code, "invalid_credentials");
  });

  await t.test("repeated sign-in attempts on a fixed address trigger 429 rate_limited", async () => {
    const c = new HttpClient({ ip: randomIp() });
    const fixedEmail = uniqueEmail("ratelimit");
    let limitedRes = null;
    for (let i = 0; i < 15; i++) {
      const res = await c.post("/api/auth/signin", {
        email: fixedEmail,
        password: "not a valid password 123",
        remember: false,
      });
      if (res.status === 429) {
        limitedRes = res;
        break;
      }
    }
    assert.ok(limitedRes, "Expected 429 rate_limited within 15 attempts");
    assert.equal(limitedRes.data?.ok, false);
    assert.equal(limitedRes.data?.code, "rate_limited");
    assert.ok(limitedRes.data?.retryAfterSeconds > 0);
  });
});
