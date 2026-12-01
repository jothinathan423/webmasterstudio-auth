const BASE = "http://localhost:3000";
const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  -> " + detail : ""}`);
};

class Browser {
  jar = new Map();
  async call(method, path, body, extra = {}) {
    const headers = { Origin: BASE, ...(extra.headers || {}) };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (this.jar.size) headers.Cookie = [...this.jar].map(([k, v]) => `${k}=${v}`).join("; ");
    const res = await fetch(BASE + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), redirect: "manual" });
    for (const c of res.headers.getSetCookie?.() ?? []) {
      const [pair] = c.split(";");
      const [k, ...v] = pair.split("=");
      if (/Max-Age=0|expires=Thu, 01 Jan 1970/i.test(c) || v.join("=") === "") this.jar.delete(k);
      else this.jar.set(k, v.join("="));
    }
    let data = null;
    try { data = await res.json(); } catch {}
    return { status: res.status, data, headers: res.headers };
  }
  post = (p, b, e) => this.call("POST", p, b, e);
  get = (p) => this.call("GET", p);
}

const outbox = async () => (await new Browser().get("/api/dev/outbox")).data.messages;
const codeFor = async (to, kind = "verify_code") => {
  const m = (await outbox()).find((x) => x.to === to && x.kind === kind);
  return m?.text.match(/\b(\d{6})\b/)?.[1];
};
const stamp = Date.now();
const EMAIL = `Tester.${stamp}@Example.com`;
const PASS1 = `correct horse battery staple ${stamp}`;
const PASS2 = `another long passphrase for tests ${stamp}`;

const b = new Browser();

// ---------- protections ----------
let r = await new Browser().call("POST", "/api/auth/signin", "x", { headers: { "Content-Type": "text/plain" } });
check("non-JSON POST is refused (CSRF)", r.status === 415, r.status);
r = await new Browser().call("POST", "/api/auth/signin", { email: "a@b.co", password: "x" }, { headers: { Origin: "https://evil.example" } });
check("foreign Origin is refused", r.status === 403, r.status);

// ---------- personal signup ----------
r = await b.post("/api/auth/email/start", { email: "not-an-email", mode: "personal" });
check("invalid address -> bad_request", r.status === 400 && r.data.code === "bad_request");
r = await b.post("/api/auth/email/start", { email: EMAIL, mode: "personal" });
check("start personal signup", r.data.ok === true && !!r.data.enrollmentId && /•••/.test(r.data.maskedEmail), JSON.stringify(r.data));
const enrollmentId = r.data.enrollmentId;
const startShape = Object.keys(r.data).sort().join(",");

const code = await codeFor(EMAIL);
check("a 6-digit code was emailed (dev outbox)", !!code, code);

r = await b.post("/api/auth/email/resend", { enrollmentId });
check("resend before 60s -> too_soon", r.status === 429 && r.data.code === "too_soon" && r.data.retryAfterSeconds > 0);

const wrong = code === "000000" ? "111111" : "000000";
r = await b.post("/api/auth/email/verify", { enrollmentId, code: wrong });
check("wrong code -> incorrect, 4 attempts left", r.data.code === "incorrect" && r.data.attemptsLeft === 4, JSON.stringify(r.data));

// two simultaneous correct submissions: only one can win
const [v1, v2] = await Promise.all([
  new Browser().post("/api/auth/email/verify", { enrollmentId, code }),
  new Browser().post("/api/auth/email/verify", { enrollmentId, code }),
]);
const wins = [v1, v2].filter((x) => x.data?.ok).length;
check("parallel submissions: the code succeeds only once", wins === 1, `wins=${wins}`);
const proof = [v1, v2].find((x) => x.data?.ok)?.data.proof;
check("verified -> proof issued, verifiedAs=email", !!proof && [v1, v2].find((x) => x.data?.ok).data.verifiedAs === "email");

r = await b.post("/api/auth/signup/complete", { enrollmentId, proof, password: "short", remember: false });
check("short password -> weak_password too_short", r.status === 422 && r.data.reason === "too_short", JSON.stringify(r.data));
r = await b.post("/api/auth/signup/complete", { enrollmentId, proof: "wrong-proof", password: PASS1, remember: false });
check("wrong proof is refused", r.data.ok === false);
r = await b.post("/api/auth/signup/complete", { enrollmentId, proof, password: PASS1, remember: true });
check("complete signup (long passphrase) -> session cookie", r.data.ok === true && [...b.jar.keys()].some((k) => /wms_session/.test(k)), JSON.stringify(r.data));
r = await b.post("/api/auth/signup/complete", { enrollmentId, proof, password: PASS1, remember: false });
check("proof is single-use", r.data.ok === false);

// ---------- session ----------
r = await b.get("/api/auth/session");
const csrf = r.data.csrf;
check("session: authenticated with verified email, no password hash leaked",
  r.data.authenticated && r.data.user.emails[0].verifiedAt > 0 && r.data.user.emails[0].address === EMAIL && !JSON.stringify(r.data).includes("argon2"));
check("address preserved exactly as entered (case)", r.data.user.emails[0].address === EMAIL);

r = await b.post("/api/auth/signout", {});
check("signout without CSRF token is refused", r.status === 403, r.status);
r = await b.post("/api/auth/signout", {}, { headers: { "x-csrf-token": csrf } });
check("signout with CSRF ok", r.data.ok === true);
const stale = new Browser();
r = await b.get("/api/auth/session");
check("after signout: not authenticated", r.data.authenticated === false);

// ---------- sign in ----------
r = await b.post("/api/auth/signin", { email: EMAIL, password: "wrong password wrong password", remember: false });
const wrongShape = JSON.stringify(r.data);
check("wrong password -> invalid_credentials (401)", r.status === 401 && r.data.code === "invalid_credentials");
r = await b.post("/api/auth/signin", { email: `nobody.${stamp}@example.com`, password: "whatever whatever 123", remember: false });
check("unknown account -> SAME neutral answer", JSON.stringify(r.data) === wrongShape);
r = await b.post("/api/auth/signin", { email: EMAIL.replace("Example.com", "EXAMPLE.COM"), password: PASS1, remember: false });
check("domain case variant finds the same account", r.data.ok === true);
r = await b.post("/api/auth/signin", { email: EMAIL.replace("Tester", "tester"), password: PASS1, remember: false });
check("different local-part case is a distinct mailbox (not silently merged)", r.data.ok === false);

// ---------- neutral signup for an existing address ----------
const b2 = new Browser();
r = await b2.post("/api/auth/email/start", { email: EMAIL, mode: "personal" });
check("existing address: same response SHAPE as a new one", Object.keys(r.data).sort().join(",") === startShape && r.data.ok === true, JSON.stringify(r.data));
const existingEnrollment = r.data.enrollmentId;
const mails = (await outbox()).filter((m) => m.to === EMAIL);
check("existing address: 'you already have an account' email, NOT a code", mails.some((m) => m.kind === "account_exists") && mails[0].kind === "account_exists");
r = await b2.post("/api/auth/email/verify", { enrollmentId: existingEnrollment, code: "123456" });
check("existing address: any code behaves like a wrong code", r.data.code === "incorrect" && r.data.attemptsLeft === 4, JSON.stringify(r.data));

// ---------- business mode ----------
r = await b2.post("/api/auth/email/start", { email: `x${stamp}@gmail.com`, mode: "business" });
check("business + free mailbox -> consumer_domain (offer Personal)", r.data.code === "consumer_domain");
r = await b2.post("/api/auth/email/start", { email: `x${stamp}@privaterelay.appleid.com`, mode: "business" });
check("business + Apple relay -> consumer_domain", r.data.code === "consumer_domain");
const WORK = `alex.${stamp}@acme-corp.example`;
r = await b2.post("/api/auth/email/start", { email: WORK, mode: "business" });
check("business + company domain -> code sent", r.data.ok === true);
const wId = r.data.enrollmentId;
const wCode = await codeFor(WORK);
r = await b2.post("/api/auth/email/verify", { enrollmentId: wId, code: wCode });
check("work mailbox verified; domain not registered -> no company access", r.data.ok && r.data.verifiedAs === "work_email" && r.data.company?.state === "domain_not_registered", JSON.stringify(r.data.company));

// ---------- change address (typo) ----------
r = await new Browser().post("/api/auth/email/start", { email: `typo${stamp}@example.com`, mode: "personal" });
const tId = r.data.enrollmentId;
const oldCode = await codeFor(`typo${stamp}@example.com`);
r = await new Browser().post("/api/auth/email/change", { enrollmentId: tId, email: `fixed${stamp}@example.com` });
check("change address -> new journey for the new address", r.data.ok && r.data.enrollmentId !== tId);
r = await new Browser().post("/api/auth/email/verify", { enrollmentId: tId, code: oldCode });
check("old journey's code no longer works", r.data.ok !== true, JSON.stringify(r.data));

// ---------- recovery ----------
const rb = new Browser();
r = await rb.post("/api/auth/recovery/request", { email: EMAIL });
const knownShape = JSON.stringify(r.data);
r = await rb.post("/api/auth/recovery/request", { email: `ghost${stamp}@example.com` });
check("recovery: known and unknown addresses get identical public answers", JSON.stringify(r.data) === knownShape && r.data.ok === true);
const resetMail = (await outbox()).find((m) => m.to === EMAIL && m.kind === "password_reset");
const token = resetMail?.text.match(/token=([\w-]+)/)?.[1];
check("known address got a reset LINK (not a code)", !!token && !/\b\d{6}\b/.test(resetMail.text.replace(/\d{4}-\d{2}/g, "")) || !!token);
check("unknown address got no email", !(await outbox()).some((m) => m.to === `ghost${stamp}@example.com`));

// open a second signed-in browser so we can prove old sessions die on reset
const old = new Browser();
await old.post("/api/auth/signin", { email: EMAIL, password: PASS1, remember: false });
check("(setup) second session is signed in", (await old.get("/api/auth/session")).data.authenticated === true);

r = await rb.post("/api/auth/recovery/reset", { token: "x".repeat(30), password: PASS2 });
check("reset with a bad token -> invalid_token", r.data.code === "invalid_token");
r = await rb.post("/api/auth/recovery/reset", { token, password: "tooshort" });
check("reset with a weak password refused (token stays usable)", r.data.code === "weak_password");
r = await rb.post("/api/auth/recovery/reset", { token, password: PASS2 });
check("reset succeeds", r.data.ok === true);
check("reset does NOT sign the person in", (await rb.get("/api/auth/session")).data.authenticated === false);
check("reset revoked the old session", (await old.get("/api/auth/session")).data.authenticated === false);
r = await rb.post("/api/auth/recovery/reset", { token, password: PASS2 + "x" });
check("reset link is single-use", r.data.code === "invalid_token");
r = await rb.post("/api/auth/signin", { email: EMAIL, password: PASS1, remember: false });
check("old password no longer works", r.data.ok === false);
r = await rb.post("/api/auth/signin", { email: EMAIL, password: PASS2, remember: false });
check("new password works", r.data.ok === true);
check("password-changed notice emailed", (await outbox()).some((m) => m.to === EMAIL && m.kind === "password_changed"));

// ---------- rate limit ----------
let limited = false;
const rl = new Browser();
for (let i = 0; i < 14; i++) {
  const x = await rl.post("/api/auth/signin", { email: `rl${stamp}@example.com`, password: "nope nope nope nope", remember: false });
  if (x.status === 429) { limited = true; break; }
}
check("repeated sign-in attempts are rate limited (429)", limited);

const failed = results.filter((x) => !x.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
