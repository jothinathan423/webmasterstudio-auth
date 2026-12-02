"use client";

import { useEffect, useId, useState, type FormEvent } from "react";
import { reauth } from "@/lib/auth-client";
import { EyeIcon } from "@/components/icons";
import { Modal } from "@/components/Modal";

type Props = {
  open: boolean;
  onClose: () => void;
  hasPassword: boolean;
  onConfirmed: () => void;
};

const fieldClass =
  "glass-field h-12 w-full rounded-xl px-3.5 text-base font-medium text-white placeholder:text-[#9db4de] " +
  "outline-none transition focus:border-sky-glow focus:ring-4 focus:ring-sky-glow/25 aria-[invalid=true]:border-red-400";

export function ReauthModal({ open, onClose, hasPassword, onConfirmed }: Props) {
  const uid = useId();
  const titleId = `${uid}-title`;
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const id = requestAnimationFrame(() => {
      setPassword("");
      setShowPassword(false);
      setError(null);
      setBusy(false);
    });
    return () => cancelAnimationFrame(id);
  }, [open]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!password) {
      setError("Enter your current password.");
      return;
    }
    setBusy(true);
    setError(null);
    const res = await reauth(password);
    setBusy(false);
    if (!res.ok) {
      if (res.code === "invalid_credentials") {
        setError("Password is incorrect.");
      } else if (res.code === "rate_limited") {
        setError(`Too many attempts. Please wait ${res.retryAfterSeconds ?? 60} seconds.`);
      } else {
        setError("Could not confirm your identity. Please try again.");
      }
      return;
    }
    setPassword("");
    onClose();
    onConfirmed();
  }

  return (
    <Modal open={open} onClose={onClose} titleId={titleId}>
      <div className="flex items-start justify-between gap-3">
        <h2 id={titleId} className="text-2xl font-extrabold tracking-[-0.02em] text-white">
          Please confirm it&apos;s you
        </h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close dialog"
          className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-white/80 transition hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-sky-glow"
        >
          ✕
        </button>
      </div>

      {hasPassword ? (
        <form onSubmit={onSubmit} noValidate className="mt-4 space-y-3">
          <p className="text-sm leading-relaxed text-white/85">
            For your security, confirm your password before making this change.
          </p>
          <div>
            <label htmlFor={`${uid}-pw`} className="mb-1 block text-sm font-semibold">
              Current password
            </label>
            <div className="relative">
              <input
                id={`${uid}-pw`}
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                aria-invalid={error !== null}
                aria-describedby={error ? `${uid}-err` : undefined}
                className={`${fieldClass} pr-11`}
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? "Hide password" : "Show password"}
                aria-pressed={showPassword}
                className="absolute top-1/2 right-1.5 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-lg text-white/90 hover:bg-white/10"
              >
                <EyeIcon off={showPassword} className="h-4 w-4" />
              </button>
            </div>
          </div>

          {error && (
            <p id={`${uid}-err`} role="alert" className="rounded-xl border border-red-400/40 bg-red-950/40 p-3 text-sm font-semibold text-red-200">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={busy}
            className="h-12 w-full rounded-xl bg-cyan-btn text-base font-bold text-[#0b4468] transition hover:brightness-110 disabled:opacity-60"
          >
            {busy ? "Confirming…" : "Confirm"}
          </button>
        </form>
      ) : (
        <div className="mt-4 space-y-4">
          <p className="text-sm leading-relaxed text-white/85">
            Your session needs a fresh sign-in before you can make this sensitive change. Please sign out and sign in again with your connected provider.
          </p>
          <button
            type="button"
            onClick={onClose}
            className="h-12 w-full rounded-xl bg-cyan-btn text-base font-bold text-[#0b4468] transition hover:brightness-110"
          >
            Got it
          </button>
        </div>
      )}
    </Modal>
  );
}
