import test from "node:test";
import assert from "node:assert/strict";
import { HttpClient } from "./lib/http.mjs";

test("Case 09: New provider presents an existing user's email", async (t) => {
  t.skip("needs /api/auth/oauth/* (PLANNED)");
  return;

  // Planned assertions once /api/auth/oauth/* is LIVE:
  const c = new HttpClient();
  const start = await c.get("/api/auth/oauth/google/start?mode=personal&returnTo=/dashboard");
  assert.ok([302, 307].includes(start.status));
  // Callback with colliding email must redirect with error=link_required,
  // not auto-merge, and require authenticated + fresh session to POST /api/auth/oauth/google/link.
});
