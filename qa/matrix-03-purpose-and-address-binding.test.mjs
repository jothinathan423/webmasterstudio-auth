import test from "node:test";
import assert from "node:assert/strict";
import { HttpClient, codeFor, uniqueEmail, uniquePassword } from "./lib/http.mjs";

test("Case 03: Personal code submitted in work, reset, or different-address flow", async () => {
  const personalEmail = uniqueEmail("case03p");
  const workEmail = uniqueEmail("case03w", "acme-corp.example");
  const otherPersonalEmail = uniqueEmail("case03o");

  // Start personal enrollment and get its code
  const pStart = await new HttpClient().post("/api/auth/email/start", { email: personalEmail, mode: "personal" });
  assert.equal(pStart.status, 200);
  const personalCode = await codeFor(personalEmail);
  assert.ok(personalCode);

  // Start work enrollment
  const wStart = await new HttpClient().post("/api/auth/email/start", { email: workEmail, mode: "business" });
  assert.equal(wStart.status, 200);

  // Start another personal enrollment (different address)
  const oStart = await new HttpClient().post("/api/auth/email/start", { email: otherPersonalEmail, mode: "personal" });
  assert.equal(oStart.status, 200);

  // 1. Submit personal code into work flow -> refused, work enrollment stays pending
  const crossWork = await new HttpClient().post("/api/auth/email/verify", {
    enrollmentId: wStart.data.enrollmentId,
    code: personalCode,
  });
  assert.equal(crossWork.data?.ok, false);
  assert.equal(crossWork.data?.code, "incorrect");

  // 2. Submit personal code into password reset flow -> refused (invalid_token)
  const crossReset = await new HttpClient().post("/api/auth/recovery/reset", {
    token: personalCode,
    password: uniquePassword(),
  });
  assert.equal(crossReset.data?.ok, false);
  assert.equal(crossReset.data?.code, "invalid_token");

  // 3. Submit personal code into different-address flow -> refused
  const crossOther = await new HttpClient().post("/api/auth/email/verify", {
    enrollmentId: oStart.data.enrollmentId,
    code: personalCode,
  });
  assert.equal(crossOther.data?.ok, false);
  assert.equal(crossOther.data?.code, "incorrect");

  // 4. Original personal code still works for its own enrollment & purpose
  const origVerify = await new HttpClient().post("/api/auth/email/verify", {
    enrollmentId: pStart.data.enrollmentId,
    code: personalCode,
  });
  assert.equal(origVerify.status, 200);
  assert.equal(origVerify.data?.ok, true);
  assert.equal(origVerify.data?.verifiedAs, "email");
  assert.ok(origVerify.data?.proof);
});
