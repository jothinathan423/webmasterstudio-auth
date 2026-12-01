"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { recoveryReset } from "@/lib/auth-client";
import { Brand, Ribbon } from "@/components/Brand";
import { EyeIcon, ShieldCheckIcon } from "@/components/icons";

const fieldClass =
  "glass-field h-11 w-full rounded-xl px-3.5 text-sm font-medium text-white placeholder:text-[#9db4de] " +
  "outline-none transition focus:border-sky-glow focus:ring-4 focus:ring-sky-glow/25 aria-[invalid=true]:border-red-400";

export default function ResetPasswordPage() {
  const uid = useId();
  const [token, setToken] = useState<string | null>(null);
  const [checkedUrl, setCheckedUrl] = useState(false);

  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [invalidToken, setInvalidToken] = useState(false);
  const [success, setSuccess] = useState(false);

  // React can run this effect twice (Strict Mode in development, or when Next re-activates a
  // cached page), and the first run removes the token from the address bar. Read it ONCE and
  // remember it in a ref, otherwise the second run sees an empty URL and shows "invalid link".
  const urlToken = useRef<string | null | undefined>(undefined);

  useEffect(() => {
    if (urlToken.current === undefined) {
      const params = new URLSearchParams(window.location.search);
      urlToken.current = params.get("token");
      if (params.toString().length > 0) {
        window.history.replaceState(null, "", "/reset-password");
      }
    }
    const t = urlToken.current;
    const id = requestAnimationFrame(() => {
      if (t) {
        setToken(t);
      } else {
        setInvalidToken(true);
      }
      setCheckedUrl(true);
    });
    return () => cancelAnimationFrame(id);
  }, []);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!token) {
      setInvalidToken(true);
      return;
    }
    if (password !== confirm) {
      setError("Passwords do not match.");
      return;
    }
    setBusy(true);
    setError(null);
    const res = await recoveryReset(token, password);
    setBusy(false);

    if (!res.ok) {
      if (res.code === "weak_password") {
        setError(res.message ?? "Choose a stronger password (at least 15 characters).");
      } else if (res.code === "invalid_token") {
        setInvalidToken(true);
        setToken(null);
        setError("This link is invalid or already used. Request a new one.");
      } else if (res.code === "rate_limited") {
        setError(`Too many attempts. Please wait ${res.retryAfterSeconds ?? 60} seconds.`);
      } else {
        setError("Could not reset your password. Please try again.");
      }
      return;
    }

    setToken(null);
    setPassword("");
    setConfirm("");
    setSuccess(true);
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
            Set a new password
          </h1>

          {!checkedUrl ? (
            <p className="mt-4 text-sm text-white/80">Preparing reset form…</p>
          ) : success ? (
            <div className="mt-4 space-y-4">
              <div role="status" aria-live="polite" className="glass-panel flex items-start gap-3 rounded-2xl p-4">
                <ShieldCheckIcon className="mt-0.5 h-6 w-6 shrink-0 text-emerald-300" />
                <p className="text-sm font-semibold text-white">
                  Password changed. For your safety you were signed out everywhere. Sign in with your new password.
                </p>
              </div>
              <Link
                href="/"
                className="flex h-11 w-full items-center justify-center rounded-xl bg-cyan-btn text-sm font-bold text-[#0b4468] shadow-[0_0_18px_rgba(53,214,246,0.35)] transition hover:brightness-110"
              >
                Sign in
              </Link>
            </div>
          ) : invalidToken ? (
            <div className="mt-4 space-y-4">
              <p role="alert" className="rounded-xl border border-red-400/40 bg-red-950/40 p-3.5 text-sm font-semibold text-red-200">
                {error ?? "This link is invalid or already used. Request a new one."}
              </p>
              <Link
                href="/"
                className="flex h-11 w-full items-center justify-center rounded-xl bg-cyan-btn text-sm font-bold text-[#0b4468] transition hover:brightness-110"
              >
                Back to sign in
              </Link>
            </div>
          ) : (
            <form onSubmit={onSubmit} noValidate className="mt-4 space-y-3">
              <div>
                <label htmlFor={`${uid}-pw`} className="mb-1 block text-xs font-semibold">
                  New password
                </label>
                <div className="relative">
                  <input
                    id={`${uid}-pw`}
                    type={showPassword ? "text" : "password"}
                    autoComplete="new-password"
                    placeholder="At least 15 characters"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    aria-invalid={error !== null}
                    aria-describedby={`${uid}-help${error ? ` ${uid}-err` : ""}`}
                    className={`${fieldClass} pr-11`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    aria-pressed={showPassword}
                    className="absolute top-1/2 right-1.5 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-lg text-white/90 hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-sky-glow"
                  >
                    <EyeIcon off={showPassword} className="h-4 w-4" />
                  </button>
                </div>
                <p id={`${uid}-help`} className="mt-1 text-[0.72rem] text-white/75">
                  At least 15 characters; a passphrase of several words works well. ({password.length} characters)
                </p>
              </div>

              <div>
                <label htmlFor={`${uid}-confirm`} className="mb-1 block text-xs font-semibold">
                  Confirm new password
                </label>
                <input
                  id={`${uid}-confirm`}
                  type={showPassword ? "text" : "password"}
                  autoComplete="new-password"
                  placeholder="Re-enter your new password"
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                  className={fieldClass}
                />
              </div>

              {error && (
                <p id={`${uid}-err`} role="alert" className="rounded-xl border border-red-400/40 bg-red-950/40 p-3 text-xs font-semibold text-red-200">
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={busy}
                className="h-11 w-full rounded-xl bg-cyan-btn text-sm font-bold text-[#0b4468] shadow-[0_0_18px_rgba(53,214,246,0.35)] transition hover:brightness-110 disabled:opacity-60"
              >
                {busy ? "Updating password…" : "Update password"}
              </button>
            </form>
          )}
        </section>
      </div>
    </main>
  );
}
