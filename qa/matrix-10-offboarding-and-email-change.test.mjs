import test from "node:test";
import assert from "node:assert/strict";
import { HttpClient } from "./lib/http.mjs";

test("Case 10: Work email changes or employee leaves Company A (Company B unaffected)", async (t) => {
  t.skip("needs /api/account/email/change/* and /api/orgs/** (PLANNED)");
  return;

  // Planned assertions once /api/account/email/change/* and /api/orgs/** are LIVE:
  const employee = new HttpClient();
  const sess = await employee.get("/api/auth/session");
  assert.equal(sess.data?.authenticated, true);
  // After removing employee from Company A, next protected request for Company A returns 403,
  // while Company B membership remains active and accessible.
});
