"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useState, type ComponentType, type FormEvent } from "react";
import {
  addressChangeConfirm,
  addressChangeStart,
  getAuthSession,
  getProviders,
  linkProvider,
  setPassword,
  signOut,
  unlinkIdentity,
  type ProviderInfo,
  type SessionUser as ServerUser,
} from "@/lib/auth-client";
import {
  getSessionUser,
  readSessionRaw,
  signOutUser,
  subscribeSession,
  type SessionUser as DemoUser,
} from "@/lib/client-auth";
import { providerName } from "@/lib/providers";
import { Ribbon } from "@/components/Brand";
import { DiscordIcon, EyeIcon, GitLabIcon, GoogleIcon, MicrosoftIcon, ShieldCheckIcon } from "@/components/icons";
import { ReauthModal } from "@/components/ReauthModal";
import { DashboardSidebar } from "@/components/DashboardSidebar";

const PROVIDER_ICON: Record<string, ComponentType<{ className?: string }>> = {
  google: GoogleIcon,
  microsoft: MicrosoftIcon,
  gitlab: GitLabIcon,
  discord: DiscordIcon,
};

const fieldClass =
  "glass-field h-10 w-full rounded-xl px-3.5 text-sm font-medium text-white placeholder:text-[#9db4de] " +
  "outline-none transition focus:border-sky-glow focus:ring-4 focus:ring-sky-glow/25";

function formatEpoch(ms: number) {
  return new Date(ms).toLocaleDateString(undefined, { dateStyle: "medium" });
}

function formatDate(iso: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "Just now";
  return date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

function initials(name: string) {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .map((part) => part[0])
      .join("")
      .slice(0, 2)
      .toUpperCase() || "?"
  );
}

function statusBadgeClass(status: string) {
  switch (status) {
    case "active":
      return "bg-emerald-400/20 text-emerald-200";
    case "pending":
      return "bg-amber-400/20 text-amber-200";
    case "suspended":
    case "removed":
      return "bg-red-400/20 text-red-200";
    default:
      return "bg-white/15 text-white/80";
  }
}

export default function DashboardPage() {
  const router = useRouter();
  const uid = useId();

  const [loaded, setLoaded] = useState(false);
  const [serverUser, setServerUser] = useState<ServerUser | null>(null);
  const [sessionMeta, setSessionMeta] = useState<{ method: string; remember: boolean; authTime: number; fresh: boolean } | null>(null);
  const [demoUser, setDemoUser] = useState<DemoUser | null>(null);
  const [enabledProviders, setEnabledProviders] = useState<ProviderInfo[]>([]);
  const [leaving, setLeaving] = useState(false);

  // Action feedback
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Add password form (when !hasPassword)
  const [newPassword, setNewPassword] = useState("");
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [pwBusy, setPwBusy] = useState(false);
  const [pwError, setPwError] = useState<string | null>(null);

  // Change email flow
  const [changeEmailOpen, setChangeEmailOpen] = useState(false);
  const [changeEmailInput, setChangeEmailInput] = useState("");
  const [changeId, setChangeId] = useState<string | null>(null);
  const [changeMasked, setChangeMasked] = useState<string | null>(null);
  const [changeCode, setChangeCode] = useState("");
  const [changeBusy, setChangeBusy] = useState(false);
  const [changeError, setChangeError] = useState<string | null>(null);
  const [changePreviewMock, setChangePreviewMock] = useState(false);

  // true = the main area shows the Profile (emails, connected accounts, password); false = the Coming soon page
  const [profileOpen, setProfileOpen] = useState(false);

  // Reauth modal
  const [reauthOpen, setReauthOpen] = useState(false);
  const [pendingAction, setPendingAction] = useState<(() => void) | null>(null);

  const loadSession = useCallback(async () => {
    const srv = await getAuthSession();
    if (srv.authenticated) {
      // The person opened an invitation link before signing in: take them back to it now that they are signed in.
      try {
        if (sessionStorage.getItem("wms_invite") && !sessionStorage.getItem("wms_invite_skip")) {
          router.replace("/invite");
          return;
        }
      } catch {
        /* storage blocked: they can open the email link again */
      }
      setServerUser(srv.user);
      setSessionMeta(srv.session);
      setDemoUser(null);
      setLoaded(true);
      setLeaving(false);
      return;
    }
    const demo = await getSessionUser();
    if (demo) {
      setServerUser(null);
      setSessionMeta(null);
      setDemoUser(demo);
      setLoaded(true);
      setLeaving(false);
      return;
    }
    setServerUser(null);
    setSessionMeta(null);
    setDemoUser(null);
    setLoaded(false);
    router.replace("/");
  }, [router]);

  // Result of linking / confirming with a provider (the provider sends the person back with ?linked=, ?link_error= ...).
  useEffect(() => {
    const id = requestAnimationFrame(() => {
      const q = new URLSearchParams(window.location.search);
      const providerId = q.get("provider") ?? q.get("linked");
      const provider = providerId ? providerName(providerId) : "provider";
      const linkError = q.get("link_error");
      const reauthError = q.get("reauth_error");
      let notice: string | null = null;
      let error: string | null = null;
      if (q.get("linked")) {
        notice = `${providerName(q.get("linked") ?? "")} connected to your account.`;
      } else if (linkError === "identity_in_use") {
        error = `That ${provider} account is already connected to a different WebMasterStudio account, so it cannot be linked here. Use another ${provider} account, or sign in to the other account and unlink it first.`;
      } else if (linkError === "access_denied") {
        error = `Linking ${provider} was cancelled.`;
      } else if (linkError) {
        error = `Linking ${provider} did not complete. Please try again.`;
      } else if (q.get("reauth") === "ok") {
        notice = "Confirmed. Please repeat the action you were doing.";
      } else if (reauthError) {
        error = `Could not confirm with ${provider}. Use the same ${provider} account that is already linked to you.`;
      }
      if (q.get("profile")) {
        window.history.replaceState(null, "", "/dashboard");
        setProfileOpen(true);
        return;
      }
      if (!notice && !error) return;
      window.history.replaceState(null, "", "/dashboard");
      setActionNotice(notice);
      setActionError(error);
      setProfileOpen(true); // the message is shown inside the Profile pop-up
    });
    return () => cancelAnimationFrame(id);
  }, []);

  useEffect(() => {
    const id = requestAnimationFrame(() => {
      void loadSession();
    });
    getProviders().then((res) => {
      if (res.ok) setEnabledProviders(res.providers);
    });

    const unsubscribe = subscribeSession(() => {
      if (!readSessionRaw()) void loadSession();
    });

    const onShow = (event: PageTransitionEvent) => {
      if (event.persisted) {
        setServerUser(null);
        setDemoUser(null);
        setLoaded(false);
        void loadSession();
      }
    };
    window.addEventListener("pageshow", onShow);

    return () => {
      cancelAnimationFrame(id);
      unsubscribe();
      window.removeEventListener("pageshow", onShow);
    };
  }, [loadSession]);

  async function onSignOut() {
    if (leaving) return;
    setLeaving(true);
    try {
      await signOut();
      if (demoUser) {
        await signOutUser();
      }
    } finally {
      setServerUser(null);
      setDemoUser(null);
      setLoaded(false);
      router.replace("/");
    }
  }

  function requireFreshAuth(retry: () => void) {
    setPendingAction(() => retry);
    setReauthOpen(true);
  }

  async function handleAddPassword(e?: FormEvent) {
    e?.preventDefault();
    setPwError(null);
    setActionNotice(null);
    if (!newPassword) {
      setPwError("Enter a password of at least 15 characters.");
      return;
    }
    setPwBusy(true);
    const res = await setPassword(newPassword);
    setPwBusy(false);

    if (!res.ok) {
      if (res.code === "recent_auth_required") {
        requireFreshAuth(() => void handleAddPassword());
        return;
      }
      if (res.code === "weak_password") {
        setPwError(res.message ?? "Choose a stronger password (at least 15 characters).");
        return;
      }
      setPwError("Could not add a password right now. Please try again.");
      return;
    }

    setNewPassword("");
    setShowNewPassword(false);
    setActionNotice("Password added to your account.");
    await loadSession();
  }

  async function handleLinkProvider(providerId: string) {
    setActionError(null);
    setActionNotice(null);
    const res = await linkProvider(providerId);
    if (!res.ok) {
      if (res.code === "recent_auth_required") {
        requireFreshAuth(() => void handleLinkProvider(providerId));
        return;
      }
      setActionError(`Linking ${providerName(providerId)} is not available yet.`);
      return;
    }
    window.location.assign(res.url);
  }

  async function handleUnlinkIdentity(identityId: string, providerId: string) {
    setActionError(null);
    setActionNotice(null);
    const res = await unlinkIdentity(identityId);
    if (!res.ok) {
      if (res.code === "recent_auth_required") {
        requireFreshAuth(() => void handleUnlinkIdentity(identityId, providerId));
        return;
      }
      if (res.code === "bad_request" || res.code === "forbidden") {
        setActionError("You must keep at least one working sign-in method.");
        return;
      }
      setActionError(`Could not unlink ${providerName(providerId)} right now.`);
      return;
    }
    setActionNotice(`${providerName(providerId)} unlinked.`);
    await loadSession();
  }

  async function handleChangeEmailStart(e?: FormEvent) {
    e?.preventDefault();
    setChangeError(null);
    const trimmed = changeEmailInput.trim();
    if (!trimmed || !trimmed.includes("@")) {
      setChangeError("Enter a valid email address.");
      return;
    }
    setChangeBusy(true);
    const res = await addressChangeStart({ email: trimmed });
    setChangeBusy(false);

    if (!res.ok) {
      if (res.code === "recent_auth_required") {
        requireFreshAuth(() => void handleChangeEmailStart());
        return;
      }
      // Preview of a not-yet-built endpoint is OPT-IN (NEXT_PUBLIC_AUTH_UI_PREVIEW=1), so a real
      // person is never told their email was changed when nothing happened.
      if (res.code === "unavailable" && process.env.NEXT_PUBLIC_AUTH_UI_PREVIEW === "1") {
        const [local, domain] = trimmed.split("@");
        setChangePreviewMock(true);
        setChangeId("preview-change-1");
        setChangeMasked(`${local.slice(0, 1)}•••@${domain}`);
        return;
      }
      setChangeError(res.message ?? "Could not start email change.");
      return;
    }

    setChangePreviewMock(false);
    setChangeId(res.changeId);
    setChangeMasked(res.maskedEmail);
  }

  async function handleChangeEmailConfirm(e: FormEvent) {
    e.preventDefault();
    if (!changeId) return;
    setChangeError(null);
    const digits = changeCode.replace(/\D/g, "");
    if (digits.length !== 6) {
      setChangeError("Enter the 6-digit code.");
      return;
    }

    if (changePreviewMock) {
      setChangeEmailOpen(false);
      setChangeId(null);
      setChangeMasked(null);
      setChangeCode("");
      setChangeEmailInput("");
      setActionNotice("Email address updated (preview mode; server endpoint pending).");
      return;
    }

    setChangeBusy(true);
    const res = await addressChangeConfirm({ changeId, code: digits });
    setChangeBusy(false);
    if (!res.ok) {
      if (res.code === "recent_auth_required") {
        requireFreshAuth(() => void handleChangeEmailConfirm(e));
        return;
      }
      setChangeError(res.message ?? "Incorrect or expired code.");
      return;
    }

    setChangeEmailOpen(false);
    setChangeId(null);
    setChangeMasked(null);
    setChangeCode("");
    setChangeEmailInput("");
    setActionNotice("Email address updated. Your previous address has been notified.");
    await loadSession();
  }

  const displayName =
    serverUser?.displayName ||
    serverUser?.emails[0]?.address ||
    demoUser?.name ||
    "Account";

  const linkedProviderIds = new Set(serverUser?.identities.map((i) => i.provider) ?? []);
  const unlinkedProviders = enabledProviders.filter((p) => !linkedProviderIds.has(p.id));
  const isLastMethod = serverUser ? !serverUser.hasPassword && serverUser.identities.length <= 1 : false;

  return (
    <main className="relative flex min-h-dvh flex-col overflow-x-clip px-3 py-3 md:px-5 md:py-5">
      <Ribbon />
      <div className="relative z-10 mx-auto flex w-full max-w-[90rem] flex-1 flex-col gap-3 md:flex-row md:gap-5">
        {/* Sidebar */}
        <DashboardSidebar
          active={profileOpen ? "profile" : "dashboard"}
          displayName={displayName}
          adminOrgs={(serverUser?.memberships ?? []).filter((m) => m.status === "active" && m.role === "admin").map((m) => ({ orgId: m.orgId, orgName: m.orgName }))}
          onDashboard={() => setProfileOpen(false)}
          onProfile={() => setProfileOpen(true)}
          onSignOut={onSignOut}
          leaving={leaving}
          loaded={loaded}
        />

        {/* Main area: either the Coming soon page or the profile */}
        <section
          className={`glass-card flex min-w-0 flex-1 flex-col rounded-3xl p-5 backdrop-blur-md md:p-8 ${
            profileOpen ? "" : "items-center justify-center p-6 text-center md:p-10"
          }`}
          aria-live="polite"
        >
          {profileOpen ? (
            <div className="mx-auto w-full max-w-4xl">
              <h1 className="mb-5 text-2xl font-extrabold tracking-[-0.03em]">Profile</h1>
          {!loaded ? (
            <p className="py-10 text-center text-sm font-semibold text-white/80">Loading your account…</p>
          ) : serverUser ? (
            <div className="space-y-6">
              {/* Profile header */}
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-4">
                  <div
                    aria-hidden="true"
                    className="grid h-14 w-14 shrink-0 place-items-center rounded-full bg-gradient-to-b from-[#58e3f8] to-[#2f7bff] text-lg font-extrabold text-[#04203a] shadow-[0_0_18px_rgba(60,140,255,0.5)]"
                  >
                    {initials(displayName)}
                  </div>
                  <div className="min-w-0">
                    <p className="flex items-center gap-1.5 text-xs font-semibold text-white/75">
                      <span className="h-2 w-2 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.9)]" aria-hidden="true" />
                      Signed in {sessionMeta ? `(${sessionMeta.method})` : ""}
                    </p>
                    <p className="truncate text-xl font-extrabold tracking-[-0.03em] md:text-2xl">{displayName}</p>
                  </div>
                </div>
              </div>

              {/* Shortcut for company administrators */}
              {serverUser.memberships
                .filter((m) => m.status === "active" && m.role === "admin")
                .map((m) => (
                  <div key={`admin-${m.orgId}`} className="glass-panel flex flex-wrap items-center justify-between gap-3 rounded-xl px-4 py-3">
                    <p className="text-sm font-semibold text-white">
                      You are an administrator of <span className="font-extrabold">{m.orgName}</span>.
                    </p>
                    <Link
                      href={`/org/${encodeURIComponent(m.orgId)}`}
                      className="rounded-lg bg-cyan-btn px-4 py-2 text-xs font-bold text-[#0b4468] transition hover:brightness-110"
                    >
                      Open admin panel
                    </Link>
                  </div>
                ))}

              {actionNotice && (
                <p role="status" className="glass-panel rounded-xl px-4 py-2.5 text-xs font-semibold text-emerald-200">
                  {actionNotice}
                </p>
              )}
              {actionError && (
                <p role="alert" className="rounded-xl border border-red-400/40 bg-red-950/40 px-4 py-2.5 text-xs font-semibold text-red-200">
                  {actionError}
                </p>
              )}

              {/* Emails */}
              <div>
                <div className="mb-2.5 flex items-center justify-between gap-2">
                  <h2 className="text-sm font-extrabold tracking-wide text-white/90 uppercase">Email addresses</h2>
                  <button
                    type="button"
                    onClick={() => {
                      setChangeEmailOpen((v) => !v);
                      setChangeError(null);
                    }}
                    className="text-xs font-bold text-mint hover:underline focus-visible:outline-2 focus-visible:outline-sky-glow"
                  >
                    {changeEmailOpen ? "Cancel change" : "Change email address"}
                  </button>
                </div>

                {changeEmailOpen && (
                  <div className="glass-panel mb-3 rounded-2xl p-4">
                    {!changeId ? (
                      <form onSubmit={handleChangeEmailStart} noValidate className="space-y-2.5">
                        <label htmlFor={`${uid}-chg-email`} className="block text-xs font-semibold">
                          New email address
                        </label>
                        <div className="flex flex-col gap-2 sm:flex-row">
                          <input
                            id={`${uid}-chg-email`}
                            type="email"
                            inputMode="email"
                            placeholder="new-address@example.com"
                            value={changeEmailInput}
                            onChange={(e) => setChangeEmailInput(e.target.value)}
                            className={fieldClass}
                          />
                          <button
                            type="submit"
                            disabled={changeBusy}
                            className="h-10 shrink-0 rounded-xl bg-cyan-btn px-4 text-xs font-bold text-[#0b4468] transition hover:brightness-110 disabled:opacity-60"
                          >
                            {changeBusy ? "Sending…" : "Send code"}
                          </button>
                        </div>
                        {changeError && (
                          <p role="alert" className="text-xs font-semibold text-red-300">
                            {changeError}
                          </p>
                        )}
                      </form>
                    ) : (
                      <form onSubmit={handleChangeEmailConfirm} noValidate className="space-y-2.5">
                        <p className="text-xs font-semibold text-sky-200">
                          Code sent to {changeMasked} {changePreviewMock ? "(preview)" : ""}
                        </p>
                        <div className="flex flex-col gap-2 sm:flex-row">
                          <input
                            type="text"
                            inputMode="numeric"
                            autoComplete="one-time-code"
                            maxLength={6}
                            placeholder="6-digit code"
                            value={changeCode}
                            onChange={(e) => setChangeCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                            className={fieldClass}
                          />
                          <button
                            type="submit"
                            disabled={changeBusy}
                            className="h-10 shrink-0 rounded-xl bg-cyan-btn px-4 text-xs font-bold text-[#0b4468] transition hover:brightness-110 disabled:opacity-60"
                          >
                            {changeBusy ? "Confirming…" : "Confirm change"}
                          </button>
                        </div>
                        {changeError && (
                          <p role="alert" className="text-xs font-semibold text-red-300">
                            {changeError}
                          </p>
                        )}
                      </form>
                    )}
                  </div>
                )}

                <div className="space-y-2">
                  {serverUser.emails.length === 0 ? (
                    <p className="glass-panel rounded-xl px-4 py-3 text-xs text-white/75">No email addresses on file.</p>
                  ) : (
                    serverUser.emails.map((em) => (
                      <div key={em.id} className="glass-panel flex flex-wrap items-center justify-between gap-2 rounded-xl px-4 py-3">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-bold text-white">{em.address}</p>
                          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[0.7rem] font-semibold">
                            <span className="rounded-md bg-white/10 px-2 py-0.5 text-white/90 capitalize">
                              {em.purpose === "work" ? "Work" : "Personal"}
                            </span>
                            {em.isLogin && <span className="rounded-md bg-sky-400/20 px-2 py-0.5 text-sky-200">Login</span>}
                            {em.isRecovery && <span className="rounded-md bg-purple-400/20 px-2 py-0.5 text-purple-200">Recovery</span>}
                          </div>
                        </div>
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-bold ${
                            em.verifiedAt ? "bg-emerald-400/20 text-emerald-200" : "bg-amber-400/20 text-amber-200"
                          }`}
                        >
                          <ShieldCheckIcon className="h-3.5 w-3.5" />
                          {em.verifiedAt ? `Verified ${formatEpoch(em.verifiedAt)}` : "Not verified"}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>

              {/* Connected accounts */}
              <div>
                <h2 className="mb-2.5 text-sm font-extrabold tracking-wide text-white/90 uppercase">Connected accounts</h2>
                <div className="space-y-2">
                  {serverUser.identities.map((ident) => {
                    const Icon = PROVIDER_ICON[ident.provider];
                    return (
                      <div key={ident.id} className="glass-panel flex flex-wrap items-center justify-between gap-3 rounded-xl px-4 py-3">
                        <div className="flex items-center gap-3">
                          {Icon && <Icon className="h-5 w-5 shrink-0" />}
                          <div>
                            <p className="text-sm font-bold text-white">{providerName(ident.provider)}</p>
                            <p className="text-xs text-white/75">
                              Linked {formatEpoch(ident.linkedAt)}
                              {ident.displayHint ? ` · ${ident.displayHint}` : ""}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={isLastMethod}
                            title={isLastMethod ? "You must keep at least one working sign-in method." : undefined}
                            onClick={() => void handleUnlinkIdentity(ident.id, ident.provider)}
                            className="glass-btn rounded-lg px-3 py-1.5 text-xs font-bold text-white disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            Unlink
                          </button>
                        </div>
                      </div>
                    );
                  })}

                  {isLastMethod && (
                    <p className="text-xs text-white/70">
                      Unlink is disabled because this is your only sign-in method. Add a password or link another provider first.
                    </p>
                  )}

                  {unlinkedProviders.length > 0 && (
                    <div className="pt-1">
                      <p className="mb-2 text-xs font-semibold text-white/75">Link another provider:</p>
                      <div className="flex flex-wrap gap-2">
                        {unlinkedProviders.map((p) => {
                          const Icon = PROVIDER_ICON[p.id];
                          return (
                            <button
                              key={p.id}
                              type="button"
                              onClick={() => void handleLinkProvider(p.id)}
                              className="glass-btn inline-flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-bold text-white transition hover:border-white"
                            >
                              {Icon && <Icon className="h-4 w-4" />}
                              Link {p.name}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Add a password (only when hasPassword is false) */}
              {!serverUser.hasPassword && (
                <div className="glass-panel rounded-2xl p-4">
                  <h2 className="text-sm font-extrabold text-white">Add a password</h2>
                  <p className="mt-1 text-xs text-white/80">
                    Set a password so you can also sign in with email and password.
                  </p>
                  <form onSubmit={handleAddPassword} noValidate className="mt-3 space-y-2.5">
                    <div className="relative">
                      <input
                        type={showNewPassword ? "text" : "password"}
                        autoComplete="new-password"
                        placeholder="At least 15 characters"
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        className={`${fieldClass} pr-11`}
                      />
                      <button
                        type="button"
                        onClick={() => setShowNewPassword((v) => !v)}
                        aria-label={showNewPassword ? "Hide password" : "Show password"}
                        aria-pressed={showNewPassword}
                        className="absolute top-1/2 right-1.5 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-lg text-white/90 hover:bg-white/10"
                      >
                        <EyeIcon off={showNewPassword} className="h-4 w-4" />
                      </button>
                    </div>
                    {pwError && (
                      <p role="alert" className="text-xs font-semibold text-red-300">
                        {pwError}
                      </p>
                    )}
                    <button
                      type="submit"
                      disabled={pwBusy}
                      className="h-10 rounded-xl bg-cyan-btn px-4 text-xs font-bold text-[#0b4468] transition hover:brightness-110 disabled:opacity-60"
                    >
                      {pwBusy ? "Saving…" : "Save password"}
                    </button>
                  </form>
                </div>
              )}

              {/* Memberships */}
              <div>
                <h2 className="mb-2.5 text-sm font-extrabold tracking-wide text-white/90 uppercase">Organizations</h2>
                {serverUser.memberships.length === 0 ? (
                  <p className="glass-panel rounded-xl px-4 py-3 text-xs text-white/75">
                    No company memberships yet.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {serverUser.memberships.map((m) => (
                      <div key={m.orgId} className="glass-panel flex flex-wrap items-center justify-between gap-3 rounded-xl px-4 py-3">
                        <div>
                          <p className="text-sm font-bold text-white">{m.orgName}</p>
                          <p className="text-xs text-white/75 capitalize">Role: {m.role}</p>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className={`rounded-full px-2.5 py-1 text-xs font-bold capitalize ${statusBadgeClass(m.status)}`}>
                            {m.status}
                          </span>
                          {m.status === "active" && m.role === "admin" && (
                            <Link
                              href={`/org/${encodeURIComponent(m.orgId)}`}
                              className="rounded-lg bg-cyan-btn px-3 py-1.5 text-xs font-bold text-[#0b4468] transition hover:brightness-110"
                            >
                              Open admin panel
                            </Link>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ) : demoUser ? (
            /* Fallback view for legacy demo provider logins until server OAuth is live */
            <div className="space-y-5">
              <div className="flex items-center gap-4">
                {demoUser.image ? (
                  <Image
                    src={demoUser.image}
                    alt={`${demoUser.name} profile picture`}
                    width={80}
                    height={80}
                    unoptimized
                    referrerPolicy="no-referrer"
                    className="h-14 w-14 shrink-0 rounded-full border-2 border-line object-cover"
                  />
                ) : (
                  <div className="grid h-14 w-14 shrink-0 place-items-center rounded-full bg-gradient-to-b from-[#58e3f8] to-[#2f7bff] text-lg font-extrabold text-[#04203a]">
                    {initials(demoUser.name)}
                  </div>
                )}
                <div className="min-w-0">
                  <p className="flex items-center gap-1.5 text-xs font-semibold text-white/75">
                    <span className="h-2 w-2 rounded-full bg-emerald-400" aria-hidden="true" />
                    Signed in ({providerName(demoUser.provider)})
                  </p>
                  <p className="truncate text-xl font-extrabold">{demoUser.name}</p>
                  <p className="truncate text-xs text-white/80">{demoUser.email ?? "No email shared"}</p>
                </div>
              </div>
              <dl className="grid grid-cols-2 gap-3">
                <div className="glass-panel rounded-xl px-4 py-3">
                  <dt className="text-[0.65rem] font-semibold text-white/70 uppercase">Provider</dt>
                  <dd className="mt-0.5 text-sm font-bold">{providerName(demoUser.provider)}</dd>
                </div>
                <div className="glass-panel rounded-xl px-4 py-3">
                  <dt className="text-[0.65rem] font-semibold text-white/70 uppercase">Signed in at</dt>
                  <dd className="mt-0.5 text-sm font-bold">{formatDate(demoUser.signedInAt)}</dd>
                </div>
              </dl>
            </div>
          ) : null}
            </div>
          ) : !loaded ? (
            <p className="text-sm font-semibold text-white/80">Loading your account…</p>
          ) : (
            <div className="max-w-xl space-y-5">
              <span className="inline-block rounded-full bg-amber-400/20 px-4 py-1.5 text-sm font-extrabold tracking-wider text-amber-200 uppercase">
                Coming soon
              </span>
              <h1 className="text-3xl font-extrabold tracking-[-0.03em] md:text-5xl">Your dashboard is on its way</h1>
              <p className="text-base text-white/80 md:text-lg">
                Welcome{displayName ? `, ${displayName}` : ""}. We are still building this space. In the meantime, open{" "}
                <button
                  type="button"
                  onClick={() => setProfileOpen(true)}
                  className="font-bold text-mint underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-sky-glow"
                >
                  Profile
                </button>{" "}
                to manage your email addresses, connected accounts and password.
              </p>
            </div>
          )}
        </section>
      </div>

      <ReauthModal
        open={reauthOpen}
        onClose={() => {
          setReauthOpen(false);
          setPendingAction(null);
        }}
        hasPassword={serverUser?.hasPassword ?? false}
        onConfirmed={() => {
          const fn = pendingAction;
          setPendingAction(null);
          fn?.();
        }}
      />
    </main>
  );
}
