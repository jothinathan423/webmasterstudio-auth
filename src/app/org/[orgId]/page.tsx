"use client";

import Link from "next/link";
import { isConsumerMailbox, looksLikeEmail } from "@/lib/consumer-domains";
import { useParams, useRouter } from "next/navigation";
import { Suspense, useCallback, useEffect, useId, useState, type FormEvent } from "react";
import {
  getAuthSession,
  orgAddDomain,
  orgCheckDomain,
  orgDomains,
  orgInvitations,
  orgInvite,
  orgMemberAction,
  orgMembers,
  orgRevokeInvitation,
  signOut,
  type OrgDomain,
  type OrgInvitation,
  type OrgMember,
  type SessionUser,
} from "@/lib/auth-client";
import { Ribbon } from "@/components/Brand";
import { DashboardSidebar } from "@/components/DashboardSidebar";
import { ReauthModal } from "@/components/ReauthModal";

type Tab = "domains" | "members" | "invitations";

const fieldClass =
  "glass-field h-10 w-full rounded-xl px-3.5 text-sm font-medium text-white placeholder:text-[#9db4de] " +
  "outline-none transition focus:border-sky-glow focus:ring-4 focus:ring-sky-glow/25";

/** The URL is only known at request time, so the page streams in behind a Suspense boundary (required for a production build). */
export default function OrgAdminPage() {
  return (
    <Suspense fallback={null}>
      <OrgAdminContent />
    </Suspense>
  );
}

function OrgAdminContent() {
  const params = useParams<{ orgId: string }>();
  const orgId = params.orgId;
  const router = useRouter();
  const uid = useId();

  const [loaded, setLoaded] = useState(false);
  const [user, setUser] = useState<SessionUser | null>(null);
  const [tab, setTab] = useState<Tab>("domains");
  const [previewMode, setPreviewMode] = useState(false);
  // The nominated first administrator has no membership yet; they may only add and verify the domain.
  const [nominee, setNominee] = useState(false);

  const [domains, setDomains] = useState<OrgDomain[]>([]);
  const [members, setMembers] = useState<OrgMember[]>([]);
  const [invitations, setInvitations] = useState<OrgInvitation[]>([]);

  const [newDomain, setNewDomain] = useState("");
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<"member" | "admin">("member");

  const [busy, setBusy] = useState(false);
  const [inviteBusy, setInviteBusy] = useState(false); // sending an invitation (and its email)
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [leaving, setLeaving] = useState(false);
  const [reauthOpen, setReauthOpen] = useState(false);
  const [pendingAction, setPendingAction] = useState<(() => void) | null>(null);

  const membership = user?.memberships.find((m) => m.orgId === orgId);
  const isAdmin = membership?.role === "admin" && membership?.status === "active";
  const isNominee = nominee && !isAdmin;

  const loadData = useCallback(async () => {
    const [dRes, mRes, iRes] = await Promise.all([
      orgDomains(orgId),
      orgMembers(orgId),
      orgInvitations(orgId),
    ]);

    // Fake preview data is OPT-IN (NEXT_PUBLIC_AUTH_UI_PREVIEW=1); otherwise say it is unavailable.
    if (!dRes.ok && dRes.code === "unavailable" && process.env.NEXT_PUBLIC_AUTH_UI_PREVIEW !== "1") {
      setError("Company administration is not available yet.");
      return;
    }
    if (!dRes.ok && dRes.code === "unavailable") {
      setPreviewMode(true);
      setDomains([
        {
          id: "dom-1",
          domain: "deftronic.org",
          status: "pending",
          challenge: {
            recordName: "_webmasterstudio-verify.deftronic.org",
            recordValue: "wms-verify=9f4a2c8e1b7d",
            expiresAt: Date.now() + 86_400_000,
          },
        },
      ]);
      setMembers([
        {
          userId: "u-1",
          displayName: "Alex Rivera",
          workEmail: "alex@deftronic.org",
          role: "admin",
          status: "active",
        },
        {
          userId: "u-2",
          displayName: "Samira Patel",
          workEmail: "samira@deftronic.org",
          role: "member",
          status: "pending",
        },
      ]);
      setInvitations([
        {
          id: "inv-1",
          email: "jordan@deftronic.org",
          role: "member",
          expiresAt: Date.now() + 7 * 86_400_000,
          consumedAt: null,
        },
      ]);
      return;
    }

    setPreviewMode(false);
    if (dRes.ok) setDomains(dRes.domains);
    if (mRes.ok) setMembers(mRes.members);
    if (iRes.ok) setInvitations(iRes.invitations);
  }, [orgId]);

  useEffect(() => {
    let active = true;
    (async () => {
      const session = await getAuthSession();
      if (!active) return;
      if (!session.authenticated) {
        router.replace("/");
        return;
      }
      setUser(session.user);
      setLoaded(true);

      const m = session.user.memberships.find((item) => item.orgId === orgId);
      if (m?.role === "admin" && m?.status === "active") {
        await loadData();
      } else {
        // Not an administrator yet: the server still lets the nominated first administrator see the domains.
        const d = await orgDomains(orgId);
        if (active && d.ok) {
          setNominee(true);
          setDomains(d.domains);
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [orgId, router, loadData]);

  function requireFreshAuth(retry: () => void) {
    setPendingAction(() => retry);
    setReauthOpen(true);
  }

  async function copyText(id: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedId(id);
      setTimeout(() => setCopiedId((curr) => (curr === id ? null : curr)), 2000);
    } catch {
      setError("Could not copy to clipboard.");
    }
  }

  async function onAddDomain(e: FormEvent) {
    e.preventDefault();
    const trimmed = newDomain.trim().toLowerCase();
    if (!trimmed) return;
    setError(null);
    setNotice(null);

    if (previewMode) {
      setDomains((prev) => [
        ...prev,
        {
          id: `dom-${Date.now()}`,
          domain: trimmed,
          status: "pending",
          challenge: {
            recordName: `_webmasterstudio-verify.${trimmed}`,
            recordValue: `wms-verify=${Math.random().toString(36).slice(2, 14)}`,
            expiresAt: Date.now() + 86_400_000,
          },
        },
      ]);
      setNewDomain("");
      setNotice(`Added ${trimmed}. Add the DNS TXT record below and check DNS.`);
      return;
    }

    setBusy(true);
    const res = await orgAddDomain(orgId, trimmed);
    setBusy(false);
    if (!res.ok) {
      if (res.code === "recent_auth_required") {
        requireFreshAuth(() => void onAddDomain(e));
        return;
      }
      setError(res.message ?? "Could not add domain.");
      return;
    }
    setNewDomain("");
    setDomains((prev) => [...prev, res.domain]);
    setNotice(`Added ${res.domain.domain}.`);
  }

  async function onCheckDns(domainId: string) {
    setError(null);
    setNotice(null);

    if (previewMode) {
      setNotice("Not found yet — DNS can take a while. Please try again after propagation.");
      return;
    }

    setBusy(true);
    const res = await orgCheckDomain(orgId, domainId);
    setBusy(false);
    if (!res.ok) {
      if (res.code === "recent_auth_required") {
        requireFreshAuth(() => void onCheckDns(domainId));
        return;
      }
      setError(res.message ?? "DNS check failed.");
      return;
    }
    setDomains((prev) => prev.map((d) => (d.id === domainId ? { ...d, status: res.status } : d)));
    if (res.status === "verified") {
      setNotice("Company domain verified.");
      if (nominee) {
        // The server may have just made this person the first administrator: refresh who they are.
        const fresh = await getAuthSession();
        if (fresh.authenticated) {
          setUser(fresh.user);
          const m = fresh.user.memberships.find((item) => item.orgId === orgId);
          if (m?.role === "admin" && m?.status === "active") {
            setNominee(false);
            setNotice("Company domain verified. You are now the administrator of this company.");
            await loadData();
          }
        }
      }
    } else {
      setNotice(res.message ?? "Not found yet — DNS can take a while.");
    }
  }

  async function onMemberAction(
    userId: string,
    action: "approve" | "reject" | "remove" | "set_role",
    role?: "admin" | "member",
  ) {
    setError(null);
    setNotice(null);

    if (previewMode) {
      setMembers((prev) =>
        prev
          .map((m) => {
            if (m.userId !== userId) return m;
            if (action === "approve") return { ...m, status: "active" as const };
            if (action === "reject" || action === "remove") return { ...m, status: "removed" as const };
            if (action === "set_role" && role) return { ...m, role };
            return m;
          })
          .filter((m) => m.status !== "removed"),
      );
      setNotice("Member updated.");
      return;
    }

    setBusy(true);
    const res = await orgMemberAction(orgId, userId, action, role);
    setBusy(false);
    if (!res.ok) {
      if (res.code === "recent_auth_required") {
        requireFreshAuth(() => void onMemberAction(userId, action, role));
        return;
      }
      setError(res.message ?? "Could not update member.");
      return;
    }
    await loadData();
    setNotice("Member updated.");
  }

  async function onInviteSubmit(e: FormEvent) {
    e.preventDefault();
    if (inviteBusy) return;
    const trimmed = inviteEmail.trim();
    if (!trimmed) {
      setError("Enter the work email address of the person you want to invite.");
      return;
    }
    if (!looksLikeEmail(trimmed)) {
      setError("Enter a valid email address, like name@company.com.");
      return;
    }
    if (isConsumerMailbox(trimmed)) {
      setError("Invite a company email address. Gmail, Outlook, iCloud and similar personal addresses can't join a company.");
      return;
    }
    const verifiedDomains = domains.filter((d) => d.status === "verified").map((d) => d.domain.toLowerCase());
    const inviteDomain = trimmed.slice(trimmed.lastIndexOf("@") + 1).toLowerCase();
    if (!previewMode && verifiedDomains.length > 0 && !verifiedDomains.includes(inviteDomain)) {
      setError(`Only addresses on your verified domain${verifiedDomains.length > 1 ? "s" : ""} can be invited: ${verifiedDomains.join(", ")}.`);
      return;
    }
    setError(null);
    setNotice(null);

    if (previewMode) {
      setInvitations((prev) => [
        ...prev,
        {
          id: `inv-${Date.now()}`,
          email: trimmed,
          role: inviteRole,
          expiresAt: Date.now() + 7 * 86_400_000,
          consumedAt: null,
        },
      ]);
      setInviteEmail("");
      setNotice(`Invitation sent to ${trimmed}.`);
      return;
    }

    setInviteBusy(true);
    const res = await orgInvite(orgId, trimmed, inviteRole);
    setInviteBusy(false);
    if (!res.ok) {
      if (res.code === "recent_auth_required") {
        requireFreshAuth(() => void onInviteSubmit(e));
        return;
      }
      setError(res.message ?? "Could not send invitation.");
      return;
    }
    setInviteEmail("");
    await loadData();
    setNotice(`Invitation emailed to ${trimmed}. The email has a link that works once and expires in 7 days.`);
  }

  async function onRevokeInvite(invitationId: string) {
    setError(null);
    setNotice(null);

    if (previewMode) {
      setInvitations((prev) => prev.filter((i) => i.id !== invitationId));
      setNotice("Invitation revoked.");
      return;
    }

    setBusy(true);
    const res = await orgRevokeInvitation(orgId, invitationId);
    setBusy(false);
    if (!res.ok) {
      if (res.code === "recent_auth_required") {
        requireFreshAuth(() => void onRevokeInvite(invitationId));
        return;
      }
      setError(res.message ?? "Could not revoke invitation.");
      return;
    }
    await loadData();
    setNotice("Invitation revoked.");
  }

  async function onSignOut() {
    if (leaving) return;
    setLeaving(true);
    try {
      await signOut();
    } finally {
      router.replace("/");
    }
  }

  const displayName = user?.displayName || user?.emails[0]?.address || "Account";

  return (
    <main className="relative flex min-h-dvh flex-col overflow-x-clip px-3 py-3 md:px-5 md:py-5">
      <Ribbon />
      <div className="relative z-10 mx-auto flex w-full max-w-[90rem] flex-1 flex-col gap-3 md:flex-row md:gap-5">
        <DashboardSidebar
          active="admin"
          activeOrgId={orgId}
          displayName={displayName}
          adminOrgs={(user?.memberships ?? []).filter((m) => m.status === "active" && m.role === "admin").map((m) => ({ orgId: m.orgId, orgName: m.orgName }))}
          onSignOut={onSignOut}
          leaving={leaving}
          loaded={loaded}
        />

        <section className="glass-card min-w-0 flex-1 rounded-3xl p-5 backdrop-blur-md md:p-8" aria-labelledby={`${uid}-title`}>
          <div className="mx-auto w-full max-w-4xl">
          {!loaded ? (
            <p className="py-10 text-center text-sm font-semibold text-white/80">Checking permissions…</p>
          ) : !isAdmin && !isNominee ? (
            <div className="space-y-4">
              <h1 id={`${uid}-title`} className="text-xl font-extrabold text-white">
                Administrator access required
              </h1>
              <p className="text-sm text-white/80">
                You do not have active administrator permissions for this organization.
              </p>
              <Link
                href="/dashboard"
                className="inline-flex h-10 items-center rounded-xl bg-cyan-btn px-4 text-xs font-bold text-[#0b4468]"
              >
                Return to dashboard
              </Link>
            </div>
          ) : (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold text-sky-200 uppercase">{isNominee ? "Company set-up" : "Organization admin"}</p>
                  <h1 id={`${uid}-title`} className="text-2xl font-extrabold tracking-[-0.03em] text-white">
                    {membership?.orgName ?? domains[0]?.domain ?? "Your company"}
                  </h1>
                </div>
                {previewMode && (
                  <span className="rounded-full bg-amber-400/20 px-3 py-1 text-xs font-bold text-amber-200">
                    Preview mode (endpoints planned)
                  </span>
                )}
              </div>

              {/* Tabs */}
              {isNominee && (
                <p className="glass-panel rounded-xl px-4 py-3 text-xs font-semibold text-sky-100">
                  You are the nominated first administrator. Add the DNS record shown below at your domain provider, then
                  click Check DNS. When the domain is verified you become the administrator and can invite people.
                </p>
              )}
              <div
                role="tablist"
                aria-label="Organization sections"
                className={`grid gap-1 rounded-xl border border-line/60 bg-[#07193f]/80 p-1 ${isNominee ? "grid-cols-1" : "grid-cols-3"}`}
              >
                {(isNominee ? (["domains"] as const) : (["domains", "members", "invitations"] as const)).map((t) => (
                  <button
                    key={t}
                    type="button"
                    role="tab"
                    aria-selected={tab === t}
                    onClick={() => {
                      setTab(t);
                      setError(null);
                      setNotice(null);
                    }}
                    className={`rounded-lg py-2 text-xs font-bold capitalize transition focus-visible:outline-2 focus-visible:outline-sky-glow md:text-sm ${
                      tab === t ? "bg-cyan-btn text-[#062b45]" : "text-white/80 hover:text-white"
                    }`}
                  >
                    {t}
                  </button>
                ))}
              </div>

              {notice && (
                <p role="status" className="glass-panel rounded-xl px-4 py-2.5 text-xs font-semibold text-emerald-200">
                  {notice}
                </p>
              )}
              {error && (
                <p role="alert" className="rounded-xl border border-red-400/40 bg-red-950/40 px-4 py-2.5 text-xs font-semibold text-red-200">
                  {error}
                </p>
              )}

              {/* Tab: Domains */}
              {tab === "domains" && (
                <div role="tabpanel" className="space-y-4">
                  <form onSubmit={onAddDomain} className="flex flex-col gap-2 sm:flex-row">
                    <label htmlFor={`${uid}-domain`} className="sr-only">
                      Company domain
                    </label>
                    <input
                      id={`${uid}-domain`}
                      type="text"
                      placeholder="deftronic.org"
                      value={newDomain}
                      onChange={(e) => setNewDomain(e.target.value)}
                      className={fieldClass}
                    />
                    <button
                      type="submit"
                      disabled={busy}
                      className="h-10 shrink-0 rounded-xl bg-cyan-btn px-4 text-xs font-bold text-[#0b4468] transition hover:brightness-110 disabled:opacity-60"
                    >
                      Add domain
                    </button>
                  </form>

                  <div className="space-y-3">
                    {domains.map((dom) => (
                      <div key={dom.id} className="glass-panel space-y-3 rounded-2xl p-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-base font-extrabold text-white">{dom.domain}</p>
                          <div className="flex items-center gap-2">
                            <span className="rounded-full bg-white/15 px-2.5 py-0.5 text-xs font-bold capitalize text-sky-100">
                              {dom.status}
                            </span>
                            {dom.status !== "verified" && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void onCheckDns(dom.id)}
                                className="rounded-lg bg-cyan-btn px-3 py-1.5 text-xs font-bold text-[#0b4468] transition hover:brightness-110"
                              >
                                Check DNS
                              </button>
                            )}
                          </div>
                        </div>

                        {dom.challenge && (
                          <div className="space-y-2 rounded-xl border border-line/40 bg-[#061434]/80 p-3 text-xs">
                            <p className="font-semibold text-white/85">
                              Add this DNS TXT record to verify domain ownership:
                            </p>
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="min-w-0">
                                <span className="text-white/60">Record name: </span>
                                <code className="break-all font-mono text-sky-200">{dom.challenge.recordName}</code>
                              </div>
                              <button
                                type="button"
                                onClick={() => void copyText(`${dom.id}-name`, dom.challenge!.recordName)}
                                className="glass-btn rounded-md px-2.5 py-1 text-[0.7rem] font-bold text-white"
                              >
                                {copiedId === `${dom.id}-name` ? "Copied" : "Copy"}
                              </button>
                            </div>
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="min-w-0">
                                <span className="text-white/60">TXT value: </span>
                                <code className="break-all font-mono text-mint">{dom.challenge.recordValue}</code>
                              </div>
                              <button
                                type="button"
                                onClick={() => void copyText(`${dom.id}-val`, dom.challenge!.recordValue)}
                                className="glass-btn rounded-md px-2.5 py-1 text-[0.7rem] font-bold text-white"
                              >
                                {copiedId === `${dom.id}-val` ? "Copied" : "Copy"}
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Tab: Members */}
              {tab === "members" && (
                <div role="tabpanel" className="space-y-2.5">
                  {members.map((m) => (
                    <div key={m.userId} className="glass-panel flex flex-wrap items-center justify-between gap-3 rounded-xl px-4 py-3">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-bold text-white">{m.displayName ?? m.workEmail ?? m.userId}</p>
                        <p className="truncate text-xs text-white/75">
                          {m.workEmail ?? "No work email"} · <span className="capitalize">{m.status}</span>
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {m.status === "pending" ? (
                          <>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void onMemberAction(m.userId, "approve")}
                              className="rounded-lg bg-cyan-btn px-3 py-1.5 text-xs font-bold text-[#0b4468]"
                            >
                              Approve
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void onMemberAction(m.userId, "reject")}
                              className="glass-btn rounded-lg px-3 py-1.5 text-xs font-bold text-red-200"
                            >
                              Reject
                            </button>
                          </>
                        ) : (
                          <>
                            <select
                              aria-label={`Role for ${m.displayName ?? m.workEmail ?? m.userId}`}
                              value={m.role}
                              disabled={busy}
                              onChange={(e) =>
                                void onMemberAction(m.userId, "set_role", e.target.value as "admin" | "member")
                              }
                              className="glass-field h-8 rounded-lg px-2 text-xs font-bold text-white"
                            >
                              <option value="member" className="bg-[#0a1636]">Member</option>
                              <option value="admin" className="bg-[#0a1636]">Admin</option>
                            </select>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void onMemberAction(m.userId, "remove")}
                              className="glass-btn rounded-lg px-3 py-1.5 text-xs font-bold text-red-200"
                            >
                              Remove
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Tab: Invitations */}
              {tab === "invitations" && (
                <div role="tabpanel" className="space-y-4">
                  <form onSubmit={onInviteSubmit} className="flex flex-col gap-2 sm:flex-row">
                    <input
                      type="email"
                      inputMode="email"
                      placeholder="colleague@company.com"
                      value={inviteEmail}
                      onChange={(e) => setInviteEmail(e.target.value)}
                      disabled={inviteBusy}
                      aria-busy={inviteBusy}
                      className={fieldClass}
                    />
                    <select
                      aria-label="Invited role"
                      value={inviteRole}
                      disabled={inviteBusy}
                      onChange={(e) => setInviteRole(e.target.value as "member" | "admin")}
                      className="glass-field h-10 rounded-xl px-3 text-xs font-bold text-white"
                    >
                      <option value="member" className="bg-[#0a1636]">Member</option>
                      <option value="admin" className="bg-[#0a1636]">Admin</option>
                    </select>
                    <button
                      type="submit"
                      disabled={busy || inviteBusy}
                      aria-busy={inviteBusy}
                      className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-xl bg-cyan-btn px-4 text-xs font-bold text-[#0b4468] transition hover:brightness-110 disabled:opacity-70"
                    >
                      {inviteBusy && (
                        <span aria-hidden="true" className="h-4 w-4 animate-spin rounded-full border-2 border-[#0b4468]/30 border-t-[#0b4468]" />
                      )}
                      {inviteBusy ? "Sending email…" : "Send invite"}
                    </button>
                  </form>

                  <div className="space-y-2">
                    {invitations.map((inv) => (
                      <div key={inv.id} className="glass-panel flex flex-wrap items-center justify-between gap-2 rounded-xl px-4 py-3">
                        <div>
                          <p className="text-sm font-bold text-white">{inv.email}</p>
                          <p className="text-xs text-white/75 capitalize">
                            Role: {inv.role} · Expires {new Date(inv.expiresAt).toLocaleDateString()}
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void onRevokeInvite(inv.id)}
                          className="glass-btn rounded-lg px-3 py-1.5 text-xs font-bold text-red-200"
                        >
                          Revoke
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
          </div>
        </section>
      </div>

      <ReauthModal
        open={reauthOpen}
        onClose={() => {
          setReauthOpen(false);
          setPendingAction(null);
        }}
        hasPassword={user?.hasPassword ?? false}
        onConfirmed={() => {
          const fn = pendingAction;
          setPendingAction(null);
          fn?.();
        }}
      />
    </main>
  );
}
