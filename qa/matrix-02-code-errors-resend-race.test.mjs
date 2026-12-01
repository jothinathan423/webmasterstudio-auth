import test from "node:test";
import assert from "node:assert/strict";
import { HttpClient, codeFor, uniqueEmail } from "./lib/http.mjs";

test("Case 02: Wrong code, expired/invalidated code, resend, and simultaneous duplicate submission", async () => {
  const c = new HttpClient();
  const email = uniqueEmail("case02");

  const start = await c.post("/api/auth/email/start", { email, mode: "personal" });
  assert.equal(start.status, 200);
  const enrollmentId = start.data.enrollmentId;
  const code = await codeFor(email);
  assert.ok(code);

  // 1. Wrong code -> incorrect + attemptsLeft (recovery action)
  const wrongCode = code === "000000" ? "111111" : "000000";
  const wrong = await c.post("/api/auth/email/verify", { enrollmentId, code: wrongCode });
  assert.equal(wrong.status, 400);
  assert.equal(wrong.data?.code, "incorrect");
  assert.equal(wrong.data?.attemptsLeft, 4);

  // 2. Resend before 60s -> too_soon + retryAfterSeconds
  const resendEarly = await c.post("/api/auth/email/resend", { enrollmentId });
  assert.equal(resendEarly.status, 429);
  assert.equal(resendEarly.data?.code, "too_soon");
  assert.ok(resendEarly.data?.retryAfterSeconds > 0);

  // 3. Two simultaneous submissions of the valid code -> only one succeeds
  const [v1, v2] = await Promise.all([
    new HttpClient().post("/api/auth/email/verify", { enrollmentId, code }),
    new HttpClient().post("/api/auth/email/verify", { enrollmentId, code }),
  ]);
  const winners = [v1, v2].filter((r) => r.data?.ok === true);
  assert.equal(winners.length, 1, `Expected exactly 1 winner, got ${winners.length}`);

  // 4. Subsequent submission of the same code fails
  const replay = await c.post("/api/auth/email/verify", { enrollmentId, code });
  assert.equal(replay.data?.ok, false);

  // 5. 5 wrong attempts lock the code (429 locked)
  const lockEmail = uniqueEmail("case02lock");
  const lockStart = await new HttpClient().post("/api/auth/email/start", { email: lockEmail, mode: "personal" });
  const lockId = lockStart.data.enrollmentId;
  const lockCode = await codeFor(lockEmail);
  const bad = lockCode === "000000" ? "111111" : "000000";
  for (let i = 0; i < 5; i++) {
    const r = await new HttpClient().post("/api/auth/email/verify", { enrollmentId: lockId, code: bad });
    assert.equal(r.data?.code, "incorrect");
    assert.equal(r.data?.attemptsLeft, 4 - i);
  }
  const locked = await new HttpClient().post("/api/auth/email/verify", { enrollmentId: lockId, code: lockCode });
  assert.equal(locked.status, 429);
  assert.equal(locked.data?.code, "locked");

  // 6. Changing email invalidates the old journey's code (returns expired)
  const typoEmail = uniqueEmail("case02typo");
  const fixedEmail = uniqueEmail("case02fixed");
  const typoStart = await new HttpClient().post("/api/auth/email/start", { email: typoEmail, mode: "personal" });
  const oldCode = await codeFor(typoEmail);
  const changed = await new HttpClient().post("/api/auth/email/change", {
    enrollmentId: typoStart.data.enrollmentId,
    email: fixedEmail,
  });
  assert.equal(changed.status, 200);
  assert.notEqual(changed.data.enrollmentId, typoStart.data.enrollmentId);
  const oldVerify = await new HttpClient().post("/api/auth/email/verify", {
    enrollmentId: typoStart.data.enrollmentId,
    code: oldCode,
  });
  assert.equal(oldVerify.status, 410);
  assert.equal(oldVerify.data?.code, "expired");
});
