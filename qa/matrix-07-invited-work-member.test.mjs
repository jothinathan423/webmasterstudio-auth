import test from "node:test";
import assert from "node:assert/strict";
import { HttpClient, uniqueEmail } from "./lib/http.mjs";

test("Case 07: Correct work inbox, verified exact domain, accepted invitation", async (t) => {
  t.skip("needs /api/orgs/** and /api/invitations/accept (PLANNED)");
  return;

  // Planned assertions once /api/orgs/** and /api/invitations/accept are LIVE:
  const c = new HttpClient();
  const invRes = await c.post("/api/invitations/accept", { token: "planned-token" });
  assert.equal(invRes.data?.ok, true);
  assert.ok(invRes.data?.orgName);
  assert.ok(["admin", "member"].includes(invRes.data?.role));
  assert.equal(invRes.data?.status, "active");

  // Reusing the invitation gives no further access
  const reuse = await c.post("/api/invitations/accept", { token: "planned-token" });
  assert.equal(reuse.data?.ok, false);
  assert.equal(reuse.data?.code, "invalid_token");

  // Unrelated org remains inaccessible
  void uniqueEmail;
});
