"use client";

import { useEffect, useId, useState, type FormEvent } from "react";
import { recoveryRequest } from "@/lib/auth-client";
import { Modal } from "@/components/Modal";

type Props = {
  open: boolean;
  onClose: () => void;
  initialEmail: string;
};

const fieldClass =
  "glass-field h-12 w-full rounded-xl px-3.5 text-base font-medium text-white placeholder:text-[#9db4de] " +
  "outline-none transition focus:border-sky-glow focus:ring-4 focus:ring-sky-glow/25 aria-[invalid=true]:border-red-400";

const NEUTRAL_MESSAGE = "If an account exists for that address, we sent instructions.";

export function ForgotPasswordModal({ open, onClose, initialEmail }: Props) {
  const uid = useId();
  const titleId = `${uid}-title`;
  const [email, setEmail] = useState(initialEmail);
  const [busy, setBusy] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const id = requestAnimationFrame(() => {
      setEmail(initialEmail);
      setSubmitted(false);
      setError(null);
      setBusy(false);
    });
    return () => cancelAnimationFrame(id);
  }, [open, initialEmail]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const trimmed = email.trim();
    if (!trimmed) {
      setError("Enter your email address.");
      return;
    }
    setBusy(true);
    setError(null);
    const res = await recoveryRequest(trimmed);
    setBusy(false);
    if (!res.ok) {
      if (res.code === "rate_limited") {
        setError(`Too many requests. Please wait ${res.retryAfterSeconds ?? 60} seconds before trying again.`);
        return;
      }
      if (res.code === "bad_request") {
        setError("Enter a valid email address.");
        return;
      }
      if (res.code === "unavailable") {
        setError("Service is temporarily unavailable. Please try again.");
        return;
      }
    }
    setSubmitted(true);
  }

  return (
    <Modal open={open} onClose={onClose} titleId={titleId}>
      <div className="flex items-start justify-between gap-3">
        <h2 id={titleId} className="text-2xl font-extrabold tracking-[-0.02em] text-white">
          Reset your password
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

      {submitted ? (
        <div className="mt-4 space-y-4">
          <p role="status" aria-live="polite" className="glass-panel rounded-xl p-3.5 text-base font-medium text-sky-100">
            {NEUTRAL_MESSAGE}
          </p>
          <button
            type="button"
            onClick={onClose}
            className="h-12 w-full rounded-xl bg-cyan-btn text-base font-bold text-[#0b4468] transition hover:brightness-110"
          >
            Back to sign in
          </button>
        </div>
      ) : (
        <form onSubmit={onSubmit} noValidate className="mt-4 space-y-3">
          <p className="text-sm leading-relaxed text-white/85">
            Enter your email address and we will send password reset instructions if it is eligible.
          </p>
          <div>
            <label htmlFor={`${uid}-email`} className="mb-1 block text-sm font-semibold">
              Email address
            </label>
            <input
              id={`${uid}-email`}
              type="email"
              inputMode="email"
              autoComplete="username"
              placeholder="you@company.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              aria-invalid={error !== null}
              aria-describedby={error ? `${uid}-err` : undefined}
              className={fieldClass}
            />
          </div>

          {error && (
            <p id={`${uid}-err`} role="alert" className="rounded-xl border border-red-400/40 bg-red-950/40 p-3 text-sm font-semibold text-red-200">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={busy}
            className="h-12 w-full rounded-xl bg-cyan-btn text-base font-bold text-[#0b4468] shadow-[0_0_18px_rgba(53,214,246,0.35)] transition hover:brightness-110 disabled:opacity-60"
          >
            {busy ? "Sending…" : "Send reset instructions"}
          </button>
        </form>
      )}
    </Modal>
  );
}
