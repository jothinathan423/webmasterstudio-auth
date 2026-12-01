// OAuth engine end-to-end checks (FED-01..04). Run with the dev server started with the fake provider on:
//   OAUTH_FAKE=1 OAUTH_FAKE_CLIENT_ID=fake-client OAUTH_FAKE_CLIENT_SECRET=fake-secret-for-dev-only npm run dev
//   PWNED_CHECK=off OAUTH_FAKE_CLIENT_ID=fake-client node --env-file=.env.local qa/phase-c.oauth.e2e.mjs
const BASE = "http://localhost:3000";
const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok: Boolean(ok) });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${!ok && detail ? "  -> " + detail : ""}`);
};
const stamp = Date.now();
let seq = 0;

class Browser {
  jar = new Map();
  csrf = null;
  ip = `10.${(stamp % 200) + 1}.${(seq++ % 250) + 1}.${Math.floor(Math.random() * 250) + 1}`;
  cookieHeader() { return [...this.jar].map(([k, v]) => `${k}=${v}`).join("; "); }
  store(res) {
    for (const c of res.headers.getSetCookie?.() ?? []) {
      const [pair] = c.split(";");
      const [k, ...v] = pair.split("=");
      if (/Max-Age=0|expires=Thu, 01 Jan 1970/i.test(c) || v.join("=") === "") this.jar.delete(k);
      else this.jar.set(k, v.join("="));
    }
  }
  async call(method, path, body) {
    const headers = { Origin: BASE, "X-Forwarded-For": this.ip };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (this.csrf) headers["x-csrf-token"] = this.csrf;
    if (this.jar.size) headers.Cookie = this.cookieHeader();
    const res = await fetch(BASE + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    this.store(res);
    let data = null;
    try { data = await res.json(); } catch {}
    return { status: res.status, data };
  }
  post = (p, b) => this.call("POST", p, b);
  get = (p) => this.call("GET", p);
  /** one navigation step, not following redirects; returns the Location */
  async nav(urlOrPath) {
    const url = urlOrPath.startsWith("http") ? urlOrPath : BASE + urlOrPath;
    const headers = { "X-Forwarded-For": this.ip };
    if (this.jar.size) headers.Cookie = this.cookieHeader();
    const res = await fetch(url, { redirect: "manual", headers });
    this.store(res);
    return { status: res.status, location: res.headers.get("location"), setCookie: res.headers.getSetCookie?.() ?? [] };
  }
  async session() {
    const r = await this.get("/api/auth/session");
    this.csrf = r.data.authenticated ? r.data.csrf : null;
    return r.data;
  }
}

const outbox = async () => (await new Browser().get("/api/dev/outbox")).data.messages;
const codeFor = async (to) => (await outbox()).find((m) => m.to === to && m.kind === "verify_code")?.text.match(/\b(\d{6})\b/)?.[1];
const PASS = `a long passphrase used only in oauth tests ${stamp}`;
const rel = (loc) => (loc ? loc.replace(BASE, "") : loc);

/** drives start -> fake authorize (with test hooks) -> callback and returns where the app sent the browser */
async function fakeSignIn(b, { mode = "personal", remember = "0", hooks = {}, startPath } = {}) {
  const s = await b.nav(startPath ?? `/api/auth/oauth/fake/start?mode=${mode}&remember=${remember}&returnTo=/dashboard`);
  if (!s.location?.includes("/api/dev/fake-idp/authorize")) return { start: s };
  const u = new URL(s.location);
  for (const [k, v] of Object.entries(hooks)) u.searchParams.set(k, v);
  const a = await b.nav(u.toString());
  const cb = a.location;
  const done = await b.nav(cb);
  return { start: s, authorize: a, callbackUrl: cb, done, to: rel(done.location) };
}

async function passwordUser(email) {
  const b = new Browser();
  const s = await b.post("/api/auth/email/start", { email, mode: "personal" });
  const v = await b.post("/api/auth/email/verify", { enrollmentId: s.data.enrollmentId, code: await codeFor(email) });
  await b.post("/api/auth/signup/complete", { enrollmentId: s.data.enrollmentId, proof: v.data.proof, password: PASS, remember: false });
  await b.session();
  return b;
}

// ---------- availability and the start step ----------
let r = await new Browser().get("/api/auth/providers");
const ids = (r.data.providers ?? []).map((p) => p.id);
check("providers list is driven by configured credentials (the four, no fake)", ["google", "microsoft", "gitlab", "discord"].every((i) => ids.includes(i)) && !ids.includes("fake"), ids.join());

let n = await new Browser().nav("/api/auth/oauth/unknown/start");
check("an unknown provider is refused with a neutral error redirect", n.status === 303 && rel(n.location).startsWith("/?error=not_configured"), rel(n.location));
n = await new Browser().nav("/api/auth/oauth/__proto__/start");
check("prototype names are not treated as providers", rel(n.location).startsWith("/?error=not_configured"), rel(n.location));

const expectHost = { google: "accounts.google.com", microsoft: "login.microsoftonline.com", gitlab: "gitlab.com", discord: "discord.com" };
for (const [id, host] of Object.entries(expectHost)) {
  const b = new Browser();
  n = await b.nav(`/api/auth/oauth/${id}/start?mode=personal&remember=0`);
  const u = n.location ? new URL(n.location) : null;
  const q = u?.searchParams;
  check(
    `${id}: start redirects to the provider with state, PKCE S256, exact redirect_uri and minimal scopes`,
    n.status === 303 && u.hostname === host && q.get("response_type") === "code" && q.get("code_challenge_method") === "S256" && (q.get("code_challenge") ?? "").length >= 40 &&
      (q.get("state") ?? "").length >= 40 && q.get("redirect_uri") === `${BASE}/api/auth/oauth/${id}/callback` && Boolean(q.get("client_id")) &&
      (id === "discord" ? q.get("scope") === "identify email" : q.get("scope") === "openid email profile"),
    n.location?.slice(0, 80),
  );
  check(`${id}: OIDC providers get a nonce, Discord (plain OAuth2) does not`, id === "discord" ? !q.get("nonce") : (q.get("nonce") ?? "").length >= 20);
  check(`${id}: binding cookie is HttpOnly + SameSite=Lax and the client secret is never in the URL`, n.setCookie.some((c) => /wms_oauth=/.test(c) && /HttpOnly/i.test(c) && /SameSite=lax/i.test(c)) && !/secret/i.test(n.location));
}

// ---------- new person: sign up with a provider ----------
const email1 = `oauth1-${stamp}@example.com`;
const b1 = new Browser();
let f = await fakeSignIn(b1, { hooks: { fake_sub: `sub-1-${stamp}`, fake_email: email1, fake_name: "Pat Provider" } });
const q1 = f.to ? new URL(f.to, BASE).searchParams : new URLSearchParams();
check("unknown person is sent to verify their contact address (no session yet)", q1.get("verify") === "1" && q1.get("provider") === "fake" && q1.get("mode") === "personal" && Boolean(q1.get("enrollment")) && !b1.jar.has("wms_session"), f.to);
let s = await b1.session();
check("no account exists until the address is proven", s.authenticated === false);
const wrong = await b1.post("/api/auth/signup/complete-provider", { enrollmentId: q1.get("enrollment"), proof: "x".repeat(30), remember: false });
check("complete-provider refuses without a real proof", wrong.status === 400, JSON.stringify(wrong.data));
const v1 = await b1.post("/api/auth/email/verify", { enrollmentId: q1.get("enrollment"), code: await codeFor(email1) });
check("the emailed code verifies the contact address", v1.data.ok && v1.data.proof, JSON.stringify(v1.data));
const c1 = await b1.post("/api/auth/signup/complete-provider", { enrollmentId: q1.get("enrollment"), proof: v1.data.proof, remember: false });
check("complete-provider creates the account and signs in", c1.data.ok === true && b1.jar.has("wms_session"), JSON.stringify(c1.data));
s = await b1.session();
check("session shows the provider identity, the verified email and NO password", s.authenticated && s.user.identities.some((i) => i.provider === "fake") && s.user.emails[0]?.address === email1 && s.user.hasPassword === false, JSON.stringify(s.user?.identities));
const again = await b1.post("/api/auth/signup/complete-provider", { enrollmentId: q1.get("enrollment"), proof: v1.data.proof, remember: false });
check("the proof is single use", again.status === 400);

// ---------- returning person ----------
const b2 = new Browser();
f = await fakeSignIn(b2, { remember: "1", hooks: { fake_sub: `sub-1-${stamp}`, fake_email: email1 } });
s = await b2.session();
check("returning person signs in straight away and lands on returnTo", f.to === "/dashboard" && s.authenticated && s.user.emails[0]?.address === email1, f.to);
check("remember=1 gives a persistent session cookie", f.done.setCookie.some((c) => /wms_session=/.test(c) && /Max-Age=\d+/i.test(c)));

// ---------- state protections ----------
const b3 = new Browser();
const st = await b3.nav("/api/auth/oauth/fake/start?mode=personal");
const au = new URL(st.location); au.searchParams.set("fake_sub", `sub-1-${stamp}`); au.searchParams.set("fake_email", email1);
const cb = (await b3.nav(au.toString())).location;
const other = new Browser();
n = await other.nav(cb);
check("callback from a different browser (no binding cookie) is refused", rel(n.location).startsWith("/?error=state_invalid"), rel(n.location));
n = await b3.nav(cb);
check("a stray attempt from another browser does not burn the state: the right browser can still finish", rel(n.location) === "/dashboard", rel(n.location));
n = await b3.nav(cb);
check("replaying the same callback is refused", rel(n.location).startsWith("/?error=state_invalid"), rel(n.location));
n = await new Browser().nav("/api/auth/oauth/fake/callback?code=abc&state=" + "z".repeat(43));
check("an invented state is refused", rel(n.location).startsWith("/?error=state_invalid"));
n = await new Browser().nav("/api/auth/oauth/fake/callback");
check("a callback with no state is refused", rel(n.location).startsWith("/?error=state_invalid"));
n = await new Browser().nav("/api/auth/oauth/google/callback?code=abc&state=" + "z".repeat(43));
check("a real provider callback with a bad state is refused", rel(n.location).startsWith("/?error=state_invalid&provider=google"), rel(n.location));

// state started for one provider cannot be used on another's callback
const bx = new Browser();
const sx = await bx.nav("/api/auth/oauth/fake/start");
const stateX = new URL(sx.location).searchParams.get("state");
n = await bx.nav(`/api/auth/oauth/google/callback?code=abc&state=${stateX}`);
check("a state issued for one provider is refused on another provider's callback", rel(n.location).startsWith("/?error=state_invalid"), rel(n.location));

// ---------- provider-side problems ----------
f = await fakeSignIn(new Browser(), { hooks: { fake_deny: "1" } });
check("person cancels at the provider -> access_denied", f.to?.startsWith("/?error=access_denied&provider=fake"), f.to);
f = await fakeSignIn(new Browser(), { hooks: { fake_sub: "n1", fake_email: `n-${stamp}@example.com`, fake_nonce: "wrong-nonce" } });
check("ID token with the wrong nonce is rejected", f.to?.startsWith("/?error=provider_error"), f.to);
f = await fakeSignIn(new Browser(), { hooks: { fake_sub: "n2", fake_email: `n2-${stamp}@example.com`, fake_iss: "https://evil.example" } });
check("ID token from the wrong issuer is rejected", f.to?.startsWith("/?error=provider_error"), f.to);
f = await fakeSignIn(new Browser(), { hooks: { fake_sub: "n3", fake_email: `n3-${stamp}@example.com`, fake_aud: "someone-elses-client" } });
check("ID token issued for another client (audience) is rejected", f.to?.startsWith("/?error=provider_error"), f.to);
f = await fakeSignIn(new Browser(), { hooks: { fake_sub: "n4" } });
check("a provider that shares no email cannot start an account", f.to?.startsWith("/?error=no_email"), f.to);
f = await fakeSignIn(new Browser(), { mode: "business", hooks: { fake_sub: "n5", fake_email: `someone-${stamp}@gmail.com` } });
check("Business mode with a personal mailbox is refused with consumer_domain", f.to?.startsWith("/?error=consumer_domain"), f.to);

// ---------- no silent takeover of an existing address ----------
const pw = await passwordUser(`existing-${stamp}@example.com`);
const pwb = new Browser();
f = await fakeSignIn(pwb, { hooks: { fake_sub: `attacker-${stamp}`, fake_email: `existing-${stamp}@example.com`, fake_verified: "1" } });
s = await pwb.session();
check("a provider claiming an existing address (even 'verified') does NOT get signed in: link_required", f.to?.startsWith("/?error=link_required") && s.authenticated === false, f.to);

// ---------- link and unlink ----------
const sPw = await pw.session();
check("(setup) password user is signed in", sPw.authenticated);
const lk = await pw.post("/api/auth/oauth/fake/link", {});
check("link start returns the provider URL for a fresh session", lk.data.ok && lk.data.url?.includes("/api/dev/fake-idp/authorize"), JSON.stringify(lk.data));
const nocsrf = new Browser(); nocsrf.jar = new Map(pw.jar);
const lkBad = await nocsrf.post("/api/auth/oauth/fake/link", {});
check("link start needs the CSRF token", lkBad.status === 403, lkBad.status);
const lu = new URL(lk.data.url); lu.searchParams.set("fake_sub", `linked-${stamp}`); lu.searchParams.set("fake_email", `other-${stamp}@example.com`);
const lcb = (await pw.nav(lu.toString())).location;
const ld = await pw.nav(lcb);
check("link completes and returns to the account page", rel(ld.location) === "/account?linked=fake", rel(ld.location));
s = await pw.session();
const idn = s.user.identities.find((i) => i.provider === "fake");
check("the account keeps its ID and now has two sign-in methods", Boolean(idn) && s.user.hasPassword, JSON.stringify(s.user.identities));

// a link callback finished by a different person is refused
const pw2 = await passwordUser(`second-${stamp}@example.com`);
const lk2 = await pw2.post("/api/auth/oauth/fake/link", {});
const l2 = new URL(lk2.data.url); l2.searchParams.set("fake_sub", `linked-${stamp}`);
const l2cb = (await pw2.nav(l2.toString())).location;
n = await pw2.nav(l2cb);
check("a provider account already linked to someone else cannot be linked again", rel(n.location).startsWith("/account?link_error=identity_in_use"), rel(n.location));

// the same provider account now signs the first user in
const bL = new Browser();
f = await fakeSignIn(bL, { hooks: { fake_sub: `linked-${stamp}`, fake_email: `other-${stamp}@example.com` } });
s = await bL.session();
check("the linked provider account signs into the SAME person", f.to === "/dashboard" && s.authenticated && s.user.emails.some((e) => e.address === `existing-${stamp}@example.com`), f.to);

// unlink
const un = await pw.post("/api/auth/identities/unlink", { identityId: idn.id });
check("unlink works while a password remains", un.data.ok === true, JSON.stringify(un.data));
s = await pw.session();
check("the identity is gone and the person still signs in with the password", !s.user.identities.some((i) => i.provider === "fake") && s.user.hasPassword);
const stranger = await pw2.post("/api/auth/identities/unlink", { identityId: idn.id });
check("a person cannot unlink someone else's identity", stranger.status === 400);

// last sign-in method
const own = b1; // provider-only account from earlier
const s1 = await own.session();
const lastId = s1.user.identities[0]?.id;
const last = await own.post("/api/auth/identities/unlink", { identityId: lastId });
check("the last sign-in method cannot be removed", last.status === 403 || last.status === 401, JSON.stringify(last.data));

// ---------- signed-out and cross-site safety ----------
n = await new Browser().post("/api/auth/oauth/fake/link", {});
check("link start needs a session", n.status === 401);
const bad = await fetch(BASE + "/api/auth/signup/complete-provider", { method: "POST", headers: { "Content-Type": "text/plain" }, body: "{}" });
check("complete-provider refuses non-JSON (cross-site form) requests", bad.status === 415, bad.status);

const failed = results.filter((x) => !x.ok);
console.log(`\n=== OAuth engine ===\n${results.length - failed.length}/${results.length} passed`);
process.exitCode = failed.length ? 1 : 0;
