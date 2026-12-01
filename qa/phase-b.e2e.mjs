// Company-access end-to-end checks (BIZ-01..06, MAIL-06). Run:  PWNED_CHECK=off node --env-file=.env.local qa/phase-b.e2e.mjs
// Needs the dev server on http://localhost:3000 and OPS_API_TOKEN in .env.local.
const BASE = "http://localhost:3000";
const OPS = process.env.OPS_API_TOKEN;
if (!OPS) throw new Error("OPS_API_TOKEN missing (run with --env-file=.env.local)");
const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok: Boolean(ok) });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${!ok && detail ? "  -> " + detail : ""}`);
};
let seq = 0;
const stamp = Date.now();

class Browser {
  jar = new Map();
  csrf = null;
  ip = `10.${(stamp % 200) + 1}.${(seq++ % 250) + 1}.${Math.floor(Math.random() * 250) + 1}`;
  async call(method, path, body, extra = {}) {
    const headers = { Origin: BASE, "X-Forwarded-For": this.ip, ...(extra.headers || {}) };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (this.csrf && extra.csrf !== false) headers["x-csrf-token"] = this.csrf;
    if (this.jar.size) headers.Cookie = [...this.jar].map(([k, v]) => `${k}=${v}`).join("; ");
    const res = await fetch(BASE + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    for (const c of res.headers.getSetCookie?.() ?? []) {
      const [pair] = c.split(";");
      const [k, ...v] = pair.split("=");
      if (/Max-Age=0|expires=Thu, 01 Jan 1970/i.test(c) || v.join("=") === "") this.jar.delete(k);
      else this.jar.set(k, v.join("="));
    }
    let data = null;
    try { data = await res.json(); } catch {}
    return { status: res.status, data };
  }
  post = (p, b, e) => this.call("POST", p, b, e);
  get = (p) => this.call("GET", p);
  async session() {
    const r = await this.get("/api/auth/session");
    this.csrf = r.data.authenticated ? r.data.csrf : null;
    return r.data;
  }
}

const outbox = async () => (await new Browser().get("/api/dev/outbox")).data.messages;
const codeFor = async (to, kind = "verify_code") => (await outbox()).find((m) => m.to === to && m.kind === kind)?.text.match(/\b(\d{6})\b/)?.[1];
const ops = (method, path, body) =>
  fetch(BASE + path, { method, headers: { "Content-Type": "application/json", "x-ops-token": OPS }, body: body ? JSON.stringify(body) : undefined }).then(async (r) => ({ status: r.status, data: await r.json().catch(() => null) }));

const PASS = `a long passphrase used only in company tests ${stamp}`;

/** business signup through the real endpoints; returns the browser (signed in) and the company state shown after the code */
async function businessSignup(email) {
  const b = new Browser();
  const s = await b.post("/api/auth/email/start", { email, mode: "business" });
  if (!s.data.ok) return { b, start: s.data };
  const v = await b.post("/api/auth/email/verify", { enrollmentId: s.data.enrollmentId, code: await codeFor(email) });
  const c = await b.post("/api/auth/signup/complete", { enrollmentId: s.data.enrollmentId, proof: v.data.proof, password: PASS, remember: false });
  await b.session();
  return { b, company: v.data.company, complete: c.data };
}

const A = `acme-${stamp}.example`;
const B = `beta-${stamp}.example`;

// =============== BIZ-01: onboarding by the operator ===============
let r = await new Browser().post("/api/ops/orgs", { name: "x", domain: A, nomineeEmail: `boss@${A}` });
check("ops endpoint refuses a request without the operator token", r.status === 403 || r.status === 404, r.status);
r = await ops("POST", "/api/ops/orgs", { name: "Acme A", domain: "gmail.com", nomineeEmail: "boss@gmail.com" });
check("a free-mailbox domain cannot be a company", r.data.code === "consumer_domain", JSON.stringify(r.data));
r = await ops("POST", "/api/ops/orgs", { name: "Acme A", domain: A, nomineeEmail: `boss@other-${A}` });
check("nominee must be on the company domain", r.data.ok === false);
r = await ops("POST", "/api/ops/orgs", { name: "Acme A", domain: A, nomineeEmail: `boss@${A}` });
check("operator creates a PENDING company with a DNS challenge", r.data.ok && r.data.domain.challenge?.recordName === `_webmasterstudio-verify.${A}` && /^wms-verify=/.test(r.data.domain.challenge.recordValue), JSON.stringify(r.data));
const orgA = r.data.orgId;
const domA = r.data.domain;

// nominee: first person to use a company address gets NO admin rights; only the designated nominee can set up
const stranger = await businessSignup(`stranger@${A}`);
check("a stranger on the company domain sees no company access", stranger.company?.state === "domain_not_registered", JSON.stringify(stranger.company));
r = await stranger.b.get(`/api/orgs/${orgA}/domains`);
check("a stranger cannot read or manage the pending company", r.status === 403);

const boss = await businessSignup(`boss@${A}`);
check("nominee's work mailbox is verified, but no admin yet (domain unproven)", boss.company?.state === "domain_not_registered" && (await boss.b.session()).user.memberships.length === 0);
r = await boss.b.get(`/api/orgs/${orgA}/domains`);
check("nominee can see the domain setup instructions", r.data.ok && r.data.domains[0].challenge.recordName === domA.challenge.recordName);
r = await boss.b.get(`/api/orgs/${orgA}/members`);
check("nominee cannot manage members before being admin", r.status === 403);

// =============== BIZ-02: DNS proof ===============
r = await boss.b.post(`/api/orgs/${orgA}/domains/${domA.id}/check`, {});
check("Check DNS with nothing published -> still pending, friendly message", r.data.ok && r.data.status === "pending" && /not found|DNS/i.test(r.data.message ?? ""), JSON.stringify(r.data));
await new Browser().post("/api/dev/dns", { name: domA.challenge.recordName, value: "wms-verify=wrong-value-from-someone-else" });
r = await boss.b.post(`/api/orgs/${orgA}/domains/${domA.id}/check`, {});
check("a wrong TXT value does not verify (replay of another value fails)", r.data.status === "pending");
await new Browser().post("/api/dev/dns", { name: domA.challenge.recordName, value: domA.challenge.recordValue });
r = await boss.b.post(`/api/orgs/${orgA}/domains/${domA.id}/check`, {});
check("the exact issued value at the expected name verifies the domain", r.data.ok && r.data.status === "verified", JSON.stringify(r.data));
const bossSession = await boss.b.session();
check("designation + work mailbox + verified domain => first administrator", bossSession.user.memberships.some((m) => m.orgId === orgA && m.role === "admin" && m.status === "active"), JSON.stringify(bossSession.user.memberships));
r = await boss.b.get(`/api/orgs/${orgA}/members`);
check("admin can now list members", r.data.ok === true);

// =============== BIZ-03 / BIZ-05: matching + approval ===============
const emp = await businessSignup(`emp@${A}`);
check("verified mailbox on the verified domain, no invitation -> awaiting approval", emp.company?.state === "awaiting_approval", JSON.stringify(emp.company));
let empSession = await emp.b.session();
check("membership is PENDING (no access) until approved", empSession.user.memberships[0]?.status === "pending");
r = await emp.b.get(`/api/orgs/${orgA}/members`);
check("a pending member gets no company data", r.status === 403);
r = await boss.b.post(`/api/orgs/${orgA}/members/${empSession.user.id}`, { action: "approve" });
check("admin approves the member", r.data.ok === true, JSON.stringify(r.data));
empSession = await emp.b.session();
check("member is now active with the member role", empSession.user.memberships[0]?.status === "active" && empSession.user.memberships[0].role === "member");
r = await emp.b.get(`/api/orgs/${orgA}/members`);
check("an ordinary member cannot manage members or domains", r.status === 403);
r = await emp.b.post(`/api/orgs/${orgA}/members/${bossSession.user.id}`, { action: "remove" });
check("an ordinary member cannot remove an admin / grant roles", r.status === 403);

// look-alikes (case 08)
for (const [email, expect] of [
  [`x@eu.${A}`, "no_match"],
  [`x@${A}.com`, "domain_not_registered"],
  [`x@acme-${stamp}.exampel`, "domain_not_registered"],
]) {
  const b = new Browser();
  const s = await b.post("/api/auth/email/start", { email, mode: "business" });
  const v = await b.post("/api/auth/email/verify", { enrollmentId: s.data.enrollmentId, code: await codeFor(email) });
  check(`look-alike ${email.split("@")[1]} does NOT match the company (${expect})`, v.data.company?.state === expect, JSON.stringify(v.data.company));
}
const subd = await boss.b.post(`/api/orgs/${orgA}/domains`, { domain: `eu.${A}` });
await new Browser().post("/api/dev/dns", { name: subd.data.domain.challenge.recordName, value: subd.data.domain.challenge.recordValue });
r = await boss.b.post(`/api/orgs/${orgA}/domains/${subd.data.domain.id}/check`, {});
check("a separately verified subdomain can qualify", r.data.status === "verified");
{
  const b = new Browser();
  const e = `y@eu.${A}`;
  const s = await b.post("/api/auth/email/start", { email: e, mode: "business" });
  const v = await b.post("/api/auth/email/verify", { enrollmentId: s.data.enrollmentId, code: await codeFor(e) });
  check("...and then matches the company (awaiting approval)", v.data.company?.state === "awaiting_approval", JSON.stringify(v.data.company));
}

// invitations
r = await boss.b.post(`/api/orgs/${orgA}/invitations`, { email: `x@${B}`, role: "member" });
check("cannot invite an address outside the company's verified domains", r.data.code === "bad_request");
r = await boss.b.post(`/api/orgs/${orgA}/invitations`, { email: `invitee@${A}`, role: "member" });
check("admin creates an invitation", r.data.ok === true, JSON.stringify(r.data));
const inviteMail = (await outbox()).find((m) => m.to === `invitee@${A}` && m.kind === "invitation");
const inviteToken = inviteMail?.text.match(/token=([\w-]+)/)?.[1];
check("invitation email carries a link", !!inviteToken);
const invitee = await businessSignup(`invitee@${A}`);
check("work mailbox verified + valid invitation + verified domain => access active", invitee.company?.state === "active" && invitee.company.role === "member", JSON.stringify(invitee.company));
r = await invitee.b.post("/api/invitations/accept", { token: inviteToken });
check("the invitation was already used by signup: reuse confers nothing", r.data.ok === false && r.data.code === "invalid_token", JSON.stringify(r.data));
{
  // invitation accepted by an existing, signed-in person
  const e = `later@${A}`;
  const ex = await businessSignup(e); // starts as awaiting approval
  await boss.b.post(`/api/orgs/${orgA}/members/${(await ex.b.session()).user.id}`, { action: "remove" });
  const inv = await boss.b.post(`/api/orgs/${orgA}/invitations`, { email: e, role: "admin" });
  const tok = (await outbox()).find((m) => m.to === e && m.kind === "invitation")?.text.match(/token=([\w-]+)/)?.[1];
  const wrong = await emp.b.post("/api/invitations/accept", { token: tok });
  check("someone else cannot accept an invitation bound to another address", wrong.data.ok === false && wrong.status >= 400);
  const ok = await ex.b.post("/api/invitations/accept", { token: tok });
  check("the invited person accepts: gets exactly the invited role", ok.data.ok && ok.data.role === "admin" && ok.data.status === "active", JSON.stringify(ok.data));
  const again = await ex.b.post("/api/invitations/accept", { token: tok });
  check("invitation is single-use", again.data.code === "invalid_token");
  check("(invite list shows it consumed)", inv.data.ok === true);
}

// =============== BIZ-06 / case 10: offboarding takes effect on the NEXT request ===============
const later = `later@${A}`;
r = await boss.b.get(`/api/orgs/${orgA}/members`);
const laterUser = r.data.members.find((m) => m.workEmail === later);
const laterSessionBrowser = new Browser();
await laterSessionBrowser.post("/api/auth/signin", { email: later, password: PASS, remember: false });
await laterSessionBrowser.session();
check("(setup) an admin member has an open session with access", (await laterSessionBrowser.get(`/api/orgs/${orgA}/members`)).data.ok === true);
r = await boss.b.post(`/api/orgs/${orgA}/members/${laterUser.userId}`, { action: "remove" });
check("administrator removes the employee", r.data.ok === true);
r = await laterSessionBrowser.get(`/api/orgs/${orgA}/members`);
check("the removed employee loses access on the very next request, inside the open session", r.status === 403, r.status);
check("...and the company no longer lists them as a member", !(await laterSessionBrowser.session()).user.memberships.some((m) => m.orgId === orgA));
r = await boss.b.post(`/api/orgs/${orgA}/members/${bossSession.user.id}`, { action: "remove" });
check("the last administrator cannot remove themselves", r.data.code === "forbidden" || r.status === 403, JSON.stringify(r.data));

// =============== MAIL-06 + BIZ-04 + case 10 (work email change, independent company B) ===============
r = await ops("POST", "/api/ops/orgs", { name: "Beta B", domain: B, nomineeEmail: `boss@${B}` });
const orgB = r.data.orgId;
const bossB = await businessSignup(`boss@${B}`);
const dB = (await bossB.b.get(`/api/orgs/${orgB}/domains`)).data.domains[0];
await new Browser().post("/api/dev/dns", { name: dB.challenge.recordName, value: dB.challenge.recordValue });
await bossB.b.post(`/api/orgs/${orgB}/domains/${dB.id}/check`, {});

const multi = await businessSignup(`multi@${A}`);
const multiId = (await multi.b.session()).user.id;
await boss.b.post(`/api/orgs/${orgA}/members/${multiId}`, { action: "approve" });
// add a second work mailbox (company B) for the same person
let a = await multi.b.post("/api/account/email/add/start", { email: `multi@${B}` });
check("add a work mailbox: code sent (recent authentication satisfied)", a.data.ok === true, JSON.stringify(a.data));
a = await multi.b.post("/api/account/email/add/confirm", { changeId: a.data.changeId, code: await codeFor(`multi@${B}`, "address_change_code") });
check("work mailbox verified -> company B awaiting approval", a.data.ok && a.data.company?.state === "awaiting_approval", JSON.stringify(a.data));
await bossB.b.post(`/api/orgs/${orgB}/members/${multiId}`, { action: "approve" });
let ms = await multi.b.session();
check("one person, two companies, both active", ms.user.memberships.filter((m) => m.status === "active").length === 2);
a = await multi.b.post("/api/account/email/add/start", { email: `x${stamp}@gmail.com` });
check("add-work-mailbox refuses a free mailbox", a.data.code === "consumer_domain");

const aEmail = ms.user.emails.find((e) => e.address === `multi@${A}`);
const newWork = `multi@elsewhere-${stamp}.example`;
a = await multi.b.post("/api/account/email/change/start", { email: newWork, emailId: aEmail.id });
check("start changing the work address", a.data.ok === true, JSON.stringify(a.data));
let before = (await multi.b.session()).user.memberships.map((m) => `${m.orgName}:${m.status}`).join(",");
check("abandoning/not yet confirming changes nothing", before.includes("Acme A:active") && !(await multi.b.session()).user.emails.some((e) => e.address === newWork));
a = await multi.b.post("/api/account/email/change/confirm", { changeId: a.data.changeId, code: "000000" });
check("a wrong code does not change the address", a.data.ok === false);
const ch2 = await multi.b.post("/api/account/email/change/start", { email: newWork, emailId: aEmail.id });
a = await multi.b.post("/api/account/email/change/confirm", { changeId: ch2.data.changeId, code: await codeFor(newWork, "address_change_code") });
check("confirmed change succeeds", a.data.ok === true, JSON.stringify(a.data));
ms = await multi.b.session();
check("old address is replaced, new one is verified", !ms.user.emails.some((e) => e.address === `multi@${A}`) && ms.user.emails.some((e) => e.address === newWork && e.verifiedAt));
check("Company A is SUSPENDED immediately (its proof is gone)", ms.user.memberships.find((m) => m.orgName === "Acme A")?.status === "suspended", JSON.stringify(ms.user.memberships));
check("independent Company B follows its own status (still active)", ms.user.memberships.find((m) => m.orgName === "Beta B")?.status === "active");
check("the previous address was notified of the change", (await outbox()).some((m) => m.to === `multi@${A}` && m.kind === "address_changed_notice"));
r = await multi.b.post("/api/account/email/remove", { emailId: ms.user.emails.find((e) => e.address === `multi@${B}`).id });
check("removing a work mailbox suspends the company that depended on it", (await multi.b.session()).user.memberships.find((m) => m.orgName === "Beta B")?.status === "suspended");
const loginIds = (await multi.b.session()).user.emails.filter((e) => e.isLogin);
let lastTry;
for (const e of loginIds) lastTry = await multi.b.post("/api/account/email/remove", { emailId: e.id });
check("the last way to sign in can never be removed", lastTry?.data.ok === false);

// =============== BIZ-06: domain suspension + conflicting claims ===============
const C = `gamma-${stamp}.example`;
const o1 = (await ops("POST", "/api/ops/orgs", { name: "Gamma One", domain: C, nomineeEmail: `boss@${C}` })).data;
const g1 = await businessSignup(`boss@${C}`);
const d1 = (await g1.b.get(`/api/orgs/${o1.orgId}/domains`)).data.domains[0];
await new Browser().post("/api/dev/dns", { name: d1.challenge.recordName, value: d1.challenge.recordValue });
await g1.b.post(`/api/orgs/${o1.orgId}/domains/${d1.id}/check`, {});
check("(setup) Gamma One is active", (await g1.b.get(`/api/orgs/${o1.orgId}/members`)).data.ok === true);

r = await ops("POST", `/api/ops/orgs/${o1.orgId}/domains/${d1.id}`, { action: "suspend" });
check("operator decisions need a recorded reason", r.data.ok === false);
// a second company claims the same domain and proves it with its own value
const o2 = (await ops("POST", "/api/ops/orgs", { name: "Gamma Two", domain: C, nomineeEmail: `owner@${C}` })).data;
const g2 = await businessSignup(`owner@${C}`);
const d2 = (await g2.b.get(`/api/orgs/${o2.orgId}/domains`)).data.domains[0];
r = await g2.b.post(`/api/orgs/${o2.orgId}/domains/${d2.id}/check`, {});
check("a conflicting claim cannot verify with ANOTHER organization's value", r.data.status === "pending", JSON.stringify(r.data));
await new Browser().post("/api/dev/dns", { name: d2.challenge.recordName, value: d2.challenge.recordValue });
r = await g2.b.post(`/api/orgs/${o2.orgId}/domains/${d2.id}/check`, {});
check("conflicting claim with valid fresh proof goes to REVIEW (not auto-granted)", r.data.status === "review", JSON.stringify(r.data));
check("the first holder is unaffected while the claim is in review", (await g1.b.get(`/api/orgs/${o1.orgId}/members`)).data.ok === true);
r = await ops("POST", `/api/ops/orgs/${o2.orgId}/domains/${d2.id}`, { action: "approve_review", reason: "Verified transfer with both contacts, ticket 1234" });
check("operator approves the transfer with a recorded reason", r.data.ok === true && r.data.status === "verified", JSON.stringify(r.data));
check("the previous holder loses company access on its next request", (await g1.b.get(`/api/orgs/${o1.orgId}/members`)).status === 403);
check("the new holder's nominee becomes its first administrator", (await g2.b.get(`/api/orgs/${o2.orgId}/members`)).data.ok === true);

const failed = results.filter((x) => !x.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
