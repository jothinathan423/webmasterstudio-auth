"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { acceptInvitation, getAuthSession } from "@/lib/auth-client";
import { Brand, Ribbon } from "@/components/Brand";
import { ShieldCheckIcon } from "@/components/icons";

export default function InvitePage() {
  const uid = useId();
  const [token, setToken] = useState<string | null>(null);
  const [checked, setChecked] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ orgName: string; role: string; status: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const urlToken = useRef<string | null | undefined>(undefined);

  useEffect(() => {
    if (urlToken.current === undefined) {
      const params = new URLSearchParams(window.location.search);
      urlToken.current = params.get("token");
      if (params.toString().length > 0) {
        window.history.replaceState(null, "", "/invite");
      }
      // Keep the link for this tab only, so the person can sign in or sign up and come straight back to it.
      try {
        if (urlToken.current) sessionStorage.setItem("wms_invite", urlToken.current);
        else urlToken.current = sessionStorage.getItem("wms_invite");
      } catch {
        /* storage blocked: they will need to open the email link again after signing in */
      }
    }
    const t = urlToken.current;

    (async () => {
      const session = await getAuthSession();
      if (t) setToken(t);
      setSignedIn(session.authenticated);
      setChecked(true);
    })();
  }, []);

  async function onAccept() {
    if (!token) {
      setError("This invitation link is invalid or expired.");
      return;
    }
    setBusy(true);
    setError(null);
    const res = await acceptInvitation(token);
    setBusy(false);

    if (res.ok || res.code === "invalid_token") {
      try {
        sessionStorage.removeItem("wms_invite"); // used or no longer valid
      } catch {
        /* nothing to clear */
      }
    }
    if (!res.ok) {
      if (res.code === "unavailable") {
        // Never pretend an invitation was accepted: tell the truth and let the person retry.
        setError("Invitations are not available right now. Please try again later.");
        return;
      }
      if (res.code === "invalid_token") {
        setError("This invitation link is invalid, expired, or already used.");
      } else {
        setError(res.message ?? "Could not accept this invitation.");
      }
      return;
    }

    setToken(null);
    setResult({ orgName: res.orgName, role: res.role, status: res.status });
  }

  return (
    <main className="relative flex min-h-dvh flex-col overflow-x-clip px-3 py-4 md:px-8 md:py-6">
      <Ribbon />
      <div className="relative z-10 m-auto w-full max-w-md">
        <header className="mb-4 md:mb-6">
          <Brand />
        </header>

        <section className="glass-card rounded-3xl p-5 backdrop-blur-md md:p-7" aria-labelledby={`${uid}-title`}>
          <h1 id={`${uid}-title`} className="text-2xl font-extrabold tracking-[-0.03em] text-white">
            Company invitation
          </h1>

          {!checked ? (
            <p className="mt-4 text-sm text-white/80">Checking your session…</p>
          ) : !token && !result ? (
            <div className="mt-4 space-y-4">
              <p role="alert" className="rounded-xl border border-red-400/40 bg-red-950/40 p-3.5 text-sm font-semibold text-red-200">
                This invitation link is missing or invalid.
              </p>
              <Link
                href="/"
                className="flex h-11 w-full items-center justify-center rounded-xl bg-cyan-btn text-sm font-bold text-[#0b4468]"
              >
                Go to sign in
              </Link>
            </div>
          ) : !signedIn ? (
            <div className="mt-4 space-y-4">
              <p className="text-sm text-white/85">
                You were invited to join a company. Sign in, or create your account, using the work email this invitation
                was sent to (choose <b>Business email</b>). You will come straight back here to accept it.
              </p>
              <Link
                href="/"
                className="flex h-11 w-full items-center justify-center rounded-xl bg-cyan-btn text-sm font-bold text-[#0b4468]"
              >
                Sign in or create account
              </Link>
            </div>
          ) : result ? (
            <div className="mt-4 space-y-4">
              <div role="status" aria-live="polite" className="glass-panel flex items-start gap-3 rounded-2xl p-4">
                <ShieldCheckIcon className="mt-0.5 h-6 w-6 shrink-0 text-emerald-300" />
                <div>
                  <p className="text-sm font-bold text-white">
                    {result.status === "active"
                      ? `You joined ${result.orgName} as ${result.role}`
                      : `Awaiting approval for ${result.orgName}`}
                  </p>
                </div>
              </div>
              <Link
                href="/dashboard"
                className="flex h-11 w-full items-center justify-center rounded-xl bg-cyan-btn text-sm font-bold text-[#0b4468]"
              >
                Go to dashboard
              </Link>
            </div>
          ) : (
            <div className="mt-4 space-y-4">
              <p className="text-sm text-white/85">
                Accept this invitation to activate your company workspace access.
              </p>
              {error && (
                <p role="alert" className="rounded-xl border border-red-400/40 bg-red-950/40 p-3 text-xs font-semibold text-red-200">
                  {error}
                </p>
              )}
              <button
                type="button"
                onClick={onAccept}
                disabled={busy}
                className="h-11 w-full rounded-xl bg-cyan-btn text-sm font-bold text-[#0b4468] shadow-[0_0_18px_rgba(53,214,246,0.35)] transition hover:brightness-110 disabled:opacity-60"
              >
                {busy ? "Accepting…" : "Accept invitation"}
              </button>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
