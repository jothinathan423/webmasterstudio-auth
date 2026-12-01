import test from "node:test";
import assert from "node:assert/strict";
import { HttpClient, getOutbox, uniqueEmail } from "./lib/http.mjs";

test("Case 04: Free mailbox or Apple relay in business mode", async () => {
  const domains = ["gmail.com", "outlook.com", "icloud.com", "privaterelay.appleid.com"];

  for (const domain of domains) {
    const c = new HttpClient();
    const email = uniqueEmail("case04", domain);
    const res = await c.post("/api/auth/email/start", { email, mode: "business" });
    assert.equal(res.status, 422, `Expected 422 for ${domain}, got ${res.status}`);
    assert.equal(res.data?.ok, false);
    assert.equal(res.data?.code, "consumer_domain");
    assert.match(res.data?.message ?? "", /Personal|work address/i);

    // No email sent and no session created
    const outbox = await getOutbox();
    assert.equal(outbox.some((m) => m.to === email), false, `No email should be sent for ${domain}`);
    const sess = await c.get("/api/auth/session");
    assert.equal(sess.data?.authenticated, false);
  }
});
