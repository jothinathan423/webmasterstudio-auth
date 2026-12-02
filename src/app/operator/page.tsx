"use client";

import { useEffect, useId, useState, type FormEvent } from "react";
import { CONSUMER_DOMAINS, looksLikeEmail } from "@/lib/consumer-domains";
import { Brand, Ribbon } from "@/components/Brand";

/**
 * OPERATOR SCREEN (BIZ-01). Our onboarding team signs in here and creates a company instead of running a command.
 *
 *  - Sign-in is the operator user name and password from the server settings. The server keeps a signed,
 *    HttpOnly, one-hour cookie; the password is never kept in the browser.
 *  - Creating a company makes a PENDING company. Nobody gets any access until the nominated person has
 *    verified their work email AND the company domain has been proved with DNS.
 *  - Before creating one, confirm the nominated person through an independent contact at the company.
 */

type OrgRow = {
  id: string;
  name: string;
  status: string;
  nominee_email: string | null;
  created_at: number;
  domain: string | null;
  domain_status: string | null;
};

const fieldClass =
  "glass-field h-11 w-full rounded-xl px-3.5 text-base font-medium text-white placeholder:text-[#9db4de] " +
  "focus:outline-2 focus:outline-sky-glow disabled:opacity-60";

const labelClass = "mb-1 block text-sm font-semibold";

function badge(status: string | null) {
  const s = status ?? "";
  if (s === "active" || s === "verified") return "bg-emerald-400/20 text-emerald-200";
  if (s === "pending") return "bg-amber-400/20 text-amber-200";
  return "bg-red-400/20 text-red-200";
}

async function call<T>(path: string, post?: unknown): Promise<{ status: number; data: T | null }> {
  try {
    const res = await fetch(path, {
      method: post === undefined ? "GET" : "POST",
      headers: post === undefined ? undefined : { "content-type": "application/json" },
      body: post === undefined ? undefined : JSON.stringify(post),
      cache: "no-store",
      credentials: "same-origin",
    });
    let data: T | null = null;
    try {
      data = (await res.json()) as T;
    } catch {
      data = null;
    }
    return { status: res.status, data };
  } catch {
    return { status: 0, data: null };
  }
}

export default function OperatorPage() {
  const uid = useId();
  const [checking, setChecking] = useState(true);
  const [signedIn, setSignedIn] = useState(false);
  const [configured, setConfigured] = useState(true);
  const [orgs, setOrgs] = useState<OrgRow[]>([]);

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");

  const [name, setName] = useState("");
  const [domain, setDomain] = useState("");
  const [nominee, setNominee] = useState("");

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<{ orgId: string; name: string; domain: string; nominee: string; emailed: boolean } | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  const linkFor = (orgId: string) => `${window.location.origin}/org/${orgId}`;

  async function loadOrgs() {
    const res = await call<{ ok: boolean; organizations: OrgRow[] }>("/api/ops/orgs");
    if (res.status === 200 && res.data?.ok) setOrgs(res.data.organizations);
    return res.status;
  }

  useEffect(() => {
    let active = true;
    (async () => {
      const me = await call<{ configured: boolean; signedIn: boolean }>("/api/ops/me");
      if (!active) return;
      setConfigured(me.data?.configured ?? false);
      if (me.data?.signedIn) {
        setSignedIn(true);
        await loadOrgs();
      }
      if (active) setChecking(false);
    })();
    return () => {
      active = false;
    };
  }, []);

  async function onSignIn(e: FormEvent) {
    e.preventDefault();
    if (!username.trim() || !password) return;
    setBusy(true);
    setError(null);
    const res = await call<{ ok: boolean; code?: string; retryAfterSeconds?: number }>("/api/ops/login", { username: username.trim(), password });
    if (res.status === 200 && res.data?.ok) {
      setPassword("");
      setSignedIn(true);
      await loadOrgs();
    } else if (res.status === 429) {
      setError("Too many attempts. Wait a few minutes and try again.");
    } else if (res.status === 404) {
      setError("Operator sign-in is switched off on this server.");
    } else if (res.status === 401) {
      setError("The user name or password is not correct.");
    } else {
      setError("Could not reach the server. Try again.");
    }
    setBusy(false);
  }

  async function onSignOut() {
    await call("/api/ops/logout", {});
    setSignedIn(false);
    setOrgs([]);
    setCreated(null);
    setError(null);
  }

  async function onCreate(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setCreated(null);

    // Check the three boxes before asking the server, with a message that says exactly what to fix.
    const cleanDomain = domain.trim().toLowerCase();
    const cleanEmail = nominee.trim();
    if (!name.trim()) return setError("Enter the company name.");
    if (!/^(?!-)[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(cleanDomain)) return setError("Enter the company domain only, like softsuave.org (no http://, no @, no spaces).");
    if (CONSUMER_DOMAINS.has(cleanDomain)) return setError(`${cleanDomain} is a free mailbox provider. Enter the company's own domain.`);
    if (!looksLikeEmail(cleanEmail)) return setError("Enter the administrator's work email, like alex@softsuave.org.");
    const emailDomain = cleanEmail.slice(cleanEmail.lastIndexOf("@") + 1).toLowerCase();
    if (emailDomain !== cleanDomain) return setError(`The administrator's email must end with @${cleanDomain}. It ends with @${emailDomain}.`);

    setBusy(true);
    setError(null);
    const res = await call<{ ok: boolean; orgId?: string; message?: string; code?: string; emailQueued?: boolean }>("/api/ops/orgs", {
      name: name.trim(),
      domain: domain.trim(),
      nomineeEmail: nominee.trim(),
    });
    setBusy(false);
    if (res.status === 200 && res.data?.ok && res.data.orgId) {
      setCreated({ orgId: res.data.orgId, name: name.trim(), domain: cleanDomain, nominee: cleanEmail, emailed: res.data.emailQueued === true });
      setName("");
      setDomain("");
      setNominee("");
      await loadOrgs();
    } else if (res.status === 403) {
      setSignedIn(false);
      setError("Your operator session ended. Sign in again.");
    } else if (res.status === 409) {
      setError(res.data?.message ?? "A company already exists for this domain.");
    } else {
      setError(res.data?.message ?? "The company could not be created. Check the three fields.");
    }
  }

  async function copy(id: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(id);
      setTimeout(() => setCopied((c) => (c === id ? null : c)), 2000);
    } catch {
      setError("Could not copy. Select the text and copy it by hand.");
    }
  }

  function messageFor(c: { orgId: string; name: string; domain: string; nominee: string }) {
    return (
      `Hello,\n\n` +
      `Your company "${c.name}" is set up in WebMasterStudio and you are named as its first administrator.\n\n` +
      `1. Go to ${window.location.origin} and choose Business email.\n` +
      `2. Sign up with ${c.nominee} and confirm the code we send to that inbox.\n` +
      `3. Open this page: ${linkFor(c.orgId)}\n` +
      `4. Add the DNS TXT record shown there for ${c.domain}, wait a few minutes, then click Check DNS.\n\n` +
      `When the domain shows Verified you become the administrator and can invite your team.`
    );
  }

  return (
    <main className="relative flex min-h-dvh flex-col overflow-x-clip px-3 py-4 md:px-8 md:py-6">
      <Ribbon />
      <div className="relative z-10 mx-auto my-auto w-full max-w-3xl">
        <header className="mb-4 md:mb-6">
          <Brand />
        </header>

        <section className="glass-card rounded-3xl p-5 backdrop-blur-md md:p-7" aria-labelledby={`${uid}-title`}>
          <p className="text-xs font-semibold text-sky-200 uppercase">Operator</p>
          <h1 id={`${uid}-title`} className="text-2xl font-extrabold tracking-[-0.03em] text-white">
            Company onboarding
          </h1>

          {checking ? (
            <p className="py-8 text-center text-sm font-semibold text-white/80">Checking…</p>
          ) : !signedIn ? (
            <form onSubmit={onSignIn} className="mt-4 space-y-4">
              <p className="text-sm text-white/80">Sign in to create and manage companies.</p>
              {!configured && (
                <p className="rounded-xl border border-amber-400/40 bg-amber-950/30 px-4 py-2.5 text-sm font-semibold text-amber-200">
                  Operator sign-in is not set up on this server yet.
                </p>
              )}
              <div>
                <label htmlFor={`${uid}-user`} className={labelClass}>
                  User name
                </label>
                <input
                  id={`${uid}-user`}
                  type="text"
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className={fieldClass}
                />
              </div>
              <div>
                <label htmlFor={`${uid}-pass`} className={labelClass}>
                  Password
                </label>
                <input
                  id={`${uid}-pass`}
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className={fieldClass}
                />
              </div>
              {error && (
                <p role="alert" className="rounded-xl border border-red-400/40 bg-red-950/40 px-4 py-2.5 text-sm font-semibold text-red-200">
                  {error}
                </p>
              )}
              <button
                type="submit"
                disabled={busy || !username.trim() || !password}
                className="h-12 w-full rounded-xl bg-cyan-btn text-base font-bold text-[#0b4468] transition hover:brightness-110 disabled:opacity-60"
              >
                {busy ? "Signing in…" : "Sign in"}
              </button>
            </form>
          ) : (
            <div className="mt-4 space-y-6">
              <div className="flex items-center justify-between gap-3">
                <p className="text-sm text-white/80">
                  Confirm the nominated person with someone at the company (for example by phone) before you create it.
                </p>
                <button type="button" onClick={() => void onSignOut()} className="glass-btn shrink-0 rounded-xl px-3.5 py-2 text-sm font-bold text-white">
                  Sign out
                </button>
              </div>

              {/* Create */}
              <form onSubmit={onCreate} className="glass-panel space-y-3 rounded-2xl p-4">
                <h2 className="text-sm font-extrabold tracking-wide text-white/90 uppercase">Create a company</h2>
                <div>
                  <label htmlFor={`${uid}-name`} className={labelClass}>
                    Company name
                  </label>
                  <input id={`${uid}-name`} type="text" placeholder="SoftSuave" value={name} onChange={(e) => setName(e.target.value)} className={fieldClass} />
                </div>
                <div>
                  <label htmlFor={`${uid}-domain`} className={labelClass}>
                    Company domain
                  </label>
                  <input
                    id={`${uid}-domain`}
                    type="text"
                    placeholder="softsuave.org"
                    value={domain}
                    onChange={(e) => setDomain(e.target.value)}
                    className={fieldClass}
                  />
                </div>
                <div>
                  <label htmlFor={`${uid}-nominee`} className={labelClass}>
                    First administrator&apos;s work email (must end with the domain)
                  </label>
                  <input
                    id={`${uid}-nominee`}
                    type="email"
                    placeholder="alex@softsuave.org"
                    value={nominee}
                    onChange={(e) => setNominee(e.target.value)}
                    className={fieldClass}
                  />
                </div>
                {error && (
                  <p role="alert" className="rounded-xl border border-red-400/40 bg-red-950/40 px-4 py-2.5 text-sm font-semibold text-red-200">
                    {error}
                  </p>
                )}
                <button
                  type="submit"
                  disabled={busy || !name.trim() || !domain.trim() || !nominee.trim()}
                  className="h-12 w-full rounded-xl bg-cyan-btn text-base font-bold text-[#0b4468] transition hover:brightness-110 disabled:opacity-60"
                >
                  {busy ? "Creating and emailing…" : "Create company"}
                </button>
              </form>

              {/* Result */}
              {created && (
                <div role="status" className="space-y-3 rounded-2xl border border-emerald-400/40 bg-emerald-950/30 p-4">
                  <p className="text-sm font-extrabold text-emerald-200">
                    {created.name} was created.{" "}
                    {created.emailed
                      ? `We emailed the set-up link to ${created.nominee}.`
                      : `Send this link to ${created.nominee}:`}
                  </p>
                  {created.emailed && <p className="text-xs text-white/80">If they do not see it, ask them to check spam, or send the link below yourself.</p>}
                  <p className="rounded-xl bg-[#061434]/80 px-3 py-2 font-mono text-xs break-all text-sky-100">{linkFor(created.orgId)}</p>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={() => void copy("msg", messageFor(created))} className="glass-btn rounded-lg px-4 py-2 text-sm font-bold text-white">
                      {copied === "msg" ? "Copied" : "Copy a ready message to send"}
                    </button>
                  </div>
                  <p className="text-xs text-white/75">
                    The company has no access yet. It becomes active only after {created.nominee} verifies the work email and the domain is proved with DNS.
                  </p>
                </div>
              )}

              {/* List */}
              <div>
                <h2 className="mb-2.5 text-sm font-extrabold tracking-wide text-white/90 uppercase">Companies</h2>
                {orgs.length === 0 ? (
                  <p className="glass-panel rounded-xl px-4 py-3 text-sm text-white/75">No companies yet.</p>
                ) : (
                  <ul className="space-y-2">
                    {orgs.map((o) => (
                      <li key={o.id} className="glass-panel flex flex-wrap items-center justify-between gap-3 rounded-xl px-4 py-3">
                        <div className="min-w-0">
                          <p className="truncate text-base font-bold text-white">{o.name}</p>
                          <p className="truncate text-sm text-white/75">
                            {o.domain ?? "no domain"} · {o.nominee_email ?? "no administrator named"}
                          </p>
                          <div className="mt-1 flex flex-wrap gap-1.5">
                            <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold capitalize ${badge(o.status)}`}>Company: {o.status}</span>
                            <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold capitalize ${badge(o.domain_status)}`}>
                              Domain: {o.domain_status ?? "none"}
                            </span>
                          </div>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
