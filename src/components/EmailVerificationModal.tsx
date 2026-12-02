"use client";

import { useRouter } from "next/navigation";
import { isConsumerMailbox, looksLikeEmail } from "@/lib/consumer-domains";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import {
  emailChange,
  emailResend,
  emailStart,
  emailVerify,
  signupComplete,
  signupCompleteProvider,
  type CompanyState,
  type EmailMode,
} from "@/lib/auth-client";
import { EyeIcon, ShieldCheckIcon } from "@/components/icons";
import { Modal } from "@/components/Modal";

export type VerificationIntent = "verify" | "signup" | "provider_verify";

export type InitialEnrollment = {
  enrollmentId: string;
  maskedEmail: string;
  resendAfterSeconds: number;
};

type Props = {
  open: boolean;
  onClose: () => void;
  initialEmail: string;
  initialMode: EmailMode;
  intent: VerificationIntent;
  initialEnrollment?: InitialEnrollment | null;
  onSwitchToPersonal?: () => void;
  onSwitchToBusiness?: () => void;
};

type Step = "enter_email" | "enter_code" | "change_email" | "choose_password" | "provider_complete" | "verified";

const fieldClass =
  "glass-field h-12 w-full rounded-xl px-3.5 text-base font-medium text-white placeholder:text-[#9db4de] " +
  "outline-none transition focus:border-sky-glow focus:ring-4 focus:ring-sky-glow/25 aria-[invalid=true]:border-red-400";

function formatCompanyDetails(company: CompanyState): {
  title: string;
  subtitle?: string;
  tone: "emerald" | "amber" | "sky";
} {
  switch (company.state) {
    case "active":
      return {
        title: "Business access active",
        subtitle: `${company.orgName} — Role: ${company.role}`,
        tone: "emerald",
      };
    case "awaiting_approval":
      return {
        title: "Awaiting company approval",
        subtitle: `${company.orgName} — Your work inbox is verified and pending administrator approval.`,
        tone: "amber",
      };
    case "domain_not_registered":
      return {
        title: "Company domain not set up yet",
        subtitle: `Domain ${company.domain} is not verified for a company workspace yet. Contact your administrator.`,
        tone: "amber",
      };
    case "no_match":
      return {
        title: "No company matches this address",
        subtitle: `No registered organization matches ${company.domain}.`,
        tone: "sky",
      };
  }
}

export function EmailVerificationModal(props: Props) {
  if (!props.open) return null;
  return <EmailVerificationModalInner {...props} />;
}

function EmailVerificationModalInner({
  open,
  onClose,
  initialEmail,
  initialMode,
  intent,
  initialEnrollment,
  onSwitchToPersonal,
  onSwitchToBusiness,
}: Props) {
  const router = useRouter();
  const uid = useId();
  const titleId = `${uid}-title`;
  const codeErrorId = `${uid}-code-error`;
  const emailErrorId = `${uid}-email-error`;
  const passwordErrorId = `${uid}-password-error`;

  const [mode, setMode] = useState<EmailMode>(initialMode);
  const [step, setStep] = useState<Step>(() =>
    initialEnrollment || initialEmail.trim() ? "enter_code" : "enter_email",
  );
  const [emailInput, setEmailInput] = useState(initialEmail);
  const [enrollmentId, setEnrollmentId] = useState<string | null>(initialEnrollment?.enrollmentId ?? null);
  const [maskedEmail, setMaskedEmail] = useState(initialEnrollment?.maskedEmail ?? "");
  const [code, setCode] = useState("");
  const [proof, setProof] = useState<string | null>(null);
  const [verifiedAs, setVerifiedAs] = useState<"email" | "work_email">("email");
  const [companyState, setCompanyState] = useState<CompanyState | undefined>(undefined);

  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [displayName, setDisplayName] = useState("");
  const [remember, setRemember] = useState(true);

  const [resendSeconds, setResendSeconds] = useState(initialEnrollment?.resendAfterSeconds ?? 0);
  const [liveAnnouncement, setLiveAnnouncement] = useState(
    initialEnrollment ? `Code sent to ${initialEnrollment.maskedEmail}` : "",
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isConsumerDomain, setIsConsumerDomain] = useState(false);
  const [isCompanyDomain, setIsCompanyDomain] = useState(false);
  const [proofExpired, setProofExpired] = useState(false);

  const codeInputRef = useRef<HTMLInputElement>(null);
  const emailInputRef = useRef<HTMLInputElement>(null);

  // Trigger initial emailStart when opened with a pre-filled address (and no initialEnrollment)
  useEffect(() => {
    const trimmed = initialEmail.trim();
    if (initialEnrollment || !trimmed) return;
    const id = requestAnimationFrame(() => {
      void startVerification(trimmed, initialMode);
    });
    return () => cancelAnimationFrame(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Countdown timer with 10-second step screen-reader announcements
  useEffect(() => {
    if (!open || resendSeconds <= 0) return;
    const timer = setTimeout(() => {
      const next = resendSeconds - 1;
      setResendSeconds(next);
      // Only talk about resending while the person is actually on the code step; after the
      // mailbox is verified a screen reader must not keep announcing the countdown.
      if (step !== "enter_code") return;
      if (next === 0) {
        setLiveAnnouncement("You can request a new verification code now.");
      } else if (next % 10 === 0) {
        setLiveAnnouncement(`Resend available in ${next} seconds.`);
      }
    }, 1000);
    return () => clearTimeout(timer);
  }, [open, resendSeconds, step]);

  function handleStartError(res: { ok: false; code: string; retryAfterSeconds?: number; message?: string }) {
    setIsConsumerDomain(false);
    setIsCompanyDomain(false);
    switch (res.code) {
      case "consumer_domain":
        setIsConsumerDomain(true);
        setError("Business mode requires a company email address, not a free mailbox or Apple relay.");
        setLiveAnnouncement("Business mode requires a company email address.");
        break;
      case "company_domain":
        setIsCompanyDomain(true);
        setError(res.message ?? "This is a company email address. Choose Business email to use it.");
        setLiveAnnouncement("This is a company address. Choose Business email.");
        break;
      case "bad_request":
        setError("Enter a valid email address.");
        setLiveAnnouncement("Enter a valid email address.");
        break;
      case "rate_limited":
        setError(`Too many requests. Please wait ${res.retryAfterSeconds ?? 60} seconds before trying again.`);
        setLiveAnnouncement(`Too many requests. Wait ${res.retryAfterSeconds ?? 60} seconds.`);
        break;
      default:
        setError("Verification service is temporarily unavailable. Please try again.");
        setLiveAnnouncement("Verification service unavailable.");
        break;
    }
  }

  async function startVerification(email: string, targetMode: EmailMode) {
    setBusy(true);
    setError(null);
    setIsConsumerDomain(false);
    setIsCompanyDomain(false);
    const res = await emailStart(email, targetMode);
    setBusy(false);
    if (!res.ok) {
      handleStartError(res);
      setStep("enter_email");
      return;
    }
    setEnrollmentId(res.enrollmentId);
    setMaskedEmail(res.maskedEmail);
    setResendSeconds(res.resendAfterSeconds);
    setCode("");
    setStep("enter_code");
    setLiveAnnouncement(`Code sent to ${res.maskedEmail}`);
    requestAnimationFrame(() => codeInputRef.current?.focus());
  }

  async function onStartSubmit(e: FormEvent) {
    e.preventDefault();
    const trimmed = emailInput.trim();
    if (!trimmed) {
      setError("Enter an email address.");
      return;
    }
    if (!looksLikeEmail(trimmed)) {
      setError("Enter a valid email address, like name@company.com.");
      return;
    }
    if (mode === "business" && isConsumerMailbox(trimmed)) {
      // Same answer the server gives, shown at once with the buttons that fix it.
      setIsConsumerDomain(true);
      setError("Business email needs a company address. Gmail, Outlook, iCloud and similar personal addresses go in Personal email.");
      setLiveAnnouncement("Business mode requires a company email address.");
      return;
    }
    await startVerification(trimmed, mode);
  }

  async function onVerifySubmit(e: FormEvent) {
    e.preventDefault();
    if (!enrollmentId) return;
    const digits = code.replace(/\D/g, "");
    if (digits.length !== 6) {
      setError("Enter the 6-digit verification code.");
      return;
    }
    setBusy(true);
    setError(null);
    const res = await emailVerify(enrollmentId, digits);
    setBusy(false);
    if (!res.ok) {
      let msg = "Verification failed. Please try again.";
      switch (res.code) {
        case "incorrect":
          msg =
            res.attemptsLeft !== undefined
              ? `That code is incorrect. ${res.attemptsLeft} ${res.attemptsLeft === 1 ? "attempt" : "attempts"} left.`
              : "That code is incorrect.";
          break;
        case "expired":
          msg = "This code has expired. Request a new code to continue.";
          break;
        case "superseded":
          msg = "A newer code was sent. Enter the latest code from your inbox.";
          break;
        case "locked":
          msg = "Too many incorrect attempts for this code. Request a new code or change email.";
          break;
        case "rate_limited":
          msg = `Too many attempts. Please wait ${res.retryAfterSeconds ?? 60} seconds.`;
          break;
        case "bad_request":
          msg = "Enter a valid 6-digit code.";
          break;
        default:
          msg = "Unable to verify right now. Please try again.";
      }
      setError(msg);
      setLiveAnnouncement(msg);
      return;
    }

    setProof(res.proof);
    setVerifiedAs(res.verifiedAs);
    setCompanyState(res.company);

    if (intent === "signup") {
      setStep("choose_password");
      setLiveAnnouncement(
        res.verifiedAs === "work_email"
          ? "Work email verified. Choose a password to finish creating your account."
          : "Email verified. Choose a password to finish creating your account.",
      );
    } else if (intent === "provider_verify") {
      setStep("provider_complete");
      setLiveAnnouncement("Email verified. Complete your account setup.");
    } else {
      setStep("verified");
      setLiveAnnouncement(res.verifiedAs === "work_email" ? "Work email verified." : "Email verified.");
    }
  }

  async function onResend() {
    if (!enrollmentId || resendSeconds > 0 || busy) return;
    setBusy(true);
    setError(null);
    const res = await emailResend(enrollmentId);
    setBusy(false);
    if (!res.ok) {
      if (res.code === "too_soon") {
        const wait = res.retryAfterSeconds ?? 60;
        setResendSeconds(wait);
        const msg = `Please wait ${wait} seconds before requesting another code.`;
        setError(msg);
        setLiveAnnouncement(msg);
      } else if (res.code === "rate_limited") {
        const wait = res.retryAfterSeconds ?? 60;
        const msg = `Too many resend requests. Please wait ${wait} seconds.`;
        setError(msg);
        setLiveAnnouncement(msg);
      } else {
        setError("Could not resend the code. Please try again.");
      }
      return;
    }
    setResendSeconds(res.resendAfterSeconds);
    setCode("");
    setLiveAnnouncement(`A new code was sent to ${maskedEmail}`);
    requestAnimationFrame(() => codeInputRef.current?.focus());
  }

  async function onChangeEmailSubmit(e: FormEvent) {
    e.preventDefault();
    const trimmed = emailInput.trim();
    if (!trimmed) {
      setError("Enter a valid email address.");
      return;
    }
    if (!enrollmentId) {
      await startVerification(trimmed, mode);
      return;
    }
    setBusy(true);
    setError(null);
    setIsConsumerDomain(false);
    setIsCompanyDomain(false);
    const res = await emailChange({ enrollmentId, email: trimmed });
    setBusy(false);
    if (!res.ok) {
      handleStartError(res);
      return;
    }
    setEnrollmentId(res.enrollmentId);
    setMaskedEmail(res.maskedEmail);
    setResendSeconds(res.resendAfterSeconds);
    setCode("");
    setStep("enter_code");
    setLiveAnnouncement(`Code sent to ${res.maskedEmail}`);
    requestAnimationFrame(() => codeInputRef.current?.focus());
  }

  async function onSignupPasswordSubmit(e: FormEvent) {
    e.preventDefault();
    if (!enrollmentId || !proof) return;
    setBusy(true);
    setError(null);
    setProofExpired(false);
    const res = await signupComplete(enrollmentId, proof, password, remember, displayName.trim() || undefined);
    setBusy(false);
    if (!res.ok) {
      if (res.code === "weak_password") {
        setError(res.message ?? "Choose a stronger password (at least 15 characters).");
      } else if (res.code === "proof_expired") {
        setProofExpired(true);
        setError("Your verification expired. Please verify your email again.");
      } else if (res.code === "rate_limited") {
        setError(`Too many requests. Please wait ${res.retryAfterSeconds ?? 60} seconds.`);
      } else {
        setError("Could not complete account creation. Please try again.");
      }
      return;
    }
    setPassword("");
    setProof(null);
    onClose();
    router.push("/dashboard");
  }

  async function onProviderCompleteSubmit(e: FormEvent) {
    e.preventDefault();
    if (!enrollmentId || !proof) return;
    setBusy(true);
    setError(null);
    setProofExpired(false);
    const res = await signupCompleteProvider(enrollmentId, proof, remember, displayName.trim() || undefined);
    setBusy(false);
    if (!res.ok) {
      if (res.code === "proof_expired") {
        setProofExpired(true);
        setError("Your verification expired. Please verify your email again.");
      } else {
        setError("Could not complete sign-up. Please try again.");
      }
      return;
    }
    setProof(null);
    onClose();
    router.push("/dashboard");
  }

  function handleUseBusinessMode() {
    setMode("business");
    setIsCompanyDomain(false);
    setError(null);
    onSwitchToBusiness?.();
    const trimmed = emailInput.trim();
    if (trimmed) void startVerification(trimmed, "business");
  }

  function handleUsePersonalMode() {
    setMode("personal");
    setIsConsumerDomain(false);
    setIsCompanyDomain(false);
    setError(null);
    onSwitchToPersonal?.();
    const trimmed = emailInput.trim();
    if (trimmed) {
      void startVerification(trimmed, "personal");
    } else {
      setStep("enter_email");
    }
  }

  function handleRestartVerification() {
    setProof(null);
    setProofExpired(false);
    setCode("");
    setPassword("");
    setError(null);
    setStep("enter_email");
    requestAnimationFrame(() => emailInputRef.current?.focus());
  }

  const companyInfo = companyState ? formatCompanyDetails(companyState) : null;

  const heading =
    step === "choose_password"
      ? "Choose a password"
      : step === "provider_complete"
        ? "Finish setting up your account"
        : step === "verified"
          ? verifiedAs === "work_email"
            ? "Work email verified"
            : "Email verified"
          : step === "change_email"
            ? "Change email address"
            : mode === "business"
              ? "Business email verification"
              : "Personal email verification";

  return (
    <Modal open={open} onClose={onClose} titleId={titleId}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 id={titleId} className="text-2xl font-extrabold tracking-[-0.02em] text-white">
            {heading}
          </h2>
          {step === "enter_code" && maskedEmail && (
            <p className="mt-1 text-sm font-semibold text-sky-200">Code sent to {maskedEmail}</p>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close dialog"
          className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-white/80 transition hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-sky-glow"
        >
          ✕
        </button>
      </div>

      {/* Screen-reader live region */}
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {liveAnnouncement}
      </div>

      {/* Step: Enter email (when opened with empty address or after error) */}
      {step === "enter_email" && (
        <form onSubmit={onStartSubmit} noValidate className="mt-4 space-y-3">
          <p className="text-sm leading-relaxed text-white/85">
            {mode === "business"
              ? "Enter your work email address. We will send a 6-digit verification code."
              : "Enter your personal email address. We will send a 6-digit verification code."}
          </p>
          <div>
            <label htmlFor={`${uid}-start-email`} className="mb-1 block text-sm font-semibold">
              {mode === "business" ? "Business email" : "Personal email"}
            </label>
            <input
              ref={emailInputRef}
              id={`${uid}-start-email`}
              type="email"
              inputMode="email"
              autoComplete="username"
              placeholder={mode === "business" ? "you@company.com" : "you@gmail.com"}
              value={emailInput}
              onChange={(e) => setEmailInput(e.target.value)}
              aria-invalid={error !== null}
              aria-describedby={error ? emailErrorId : undefined}
              className={fieldClass}
            />
          </div>

          {error && (
            <div id={emailErrorId} role="alert" className="rounded-xl border border-red-400/40 bg-red-950/40 p-3 text-sm font-semibold text-red-200">
              <p>{error}</p>
              {isCompanyDomain && (
                <div className="mt-2.5 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={handleUseBusinessMode}
                    className="rounded-lg bg-cyan-btn px-3 py-1.5 text-sm font-bold text-[#0b4468] transition hover:brightness-110 focus-visible:outline-2 focus-visible:outline-white"
                  >
                    Use Business email
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsCompanyDomain(false);
                      setError(null);
                      setEmailInput("");
                      emailInputRef.current?.focus();
                    }}
                    className="glass-btn rounded-lg px-3 py-1.5 text-sm font-bold text-white"
                  >
                    Enter a personal address
                  </button>
                </div>
              )}
              {isConsumerDomain && (
                <div className="mt-2.5 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={handleUsePersonalMode}
                    className="rounded-lg bg-cyan-btn px-3 py-1.5 text-sm font-bold text-[#0b4468] transition hover:brightness-110 focus-visible:outline-2 focus-visible:outline-white"
                  >
                    Use Personal email
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsConsumerDomain(false);
    setIsCompanyDomain(false);
                      setError(null);
                      setEmailInput("");
                      emailInputRef.current?.focus();
                    }}
                    className="glass-btn rounded-lg px-3 py-1.5 text-sm font-bold text-white"
                  >
                    Enter a different work address
                  </button>
                </div>
              )}
            </div>
          )}

          <button
            type="submit"
            disabled={busy}
            className="h-12 w-full rounded-xl bg-cyan-btn text-base font-bold text-[#0b4468] shadow-[0_0_18px_rgba(53,214,246,0.35)] transition hover:brightness-110 focus-visible:outline-2 focus-visible:outline-white disabled:opacity-60"
          >
            {busy ? "Sending code…" : "Send verification code"}
          </button>
        </form>
      )}

      {/* Step: Enter 6-digit code */}
      {step === "enter_code" && (
        <form onSubmit={onVerifySubmit} noValidate className="mt-4 space-y-3">
          {busy && !maskedEmail ? (
            <p className="py-4 text-center text-base font-semibold text-white/80">Sending verification code…</p>
          ) : (
            <>
              <div>
                <label htmlFor={`${uid}-code`} className="mb-1 block text-sm font-semibold">
                  6-digit verification code
                </label>
                <input
                  ref={codeInputRef}
                  id={`${uid}-code`}
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  placeholder="123456"
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                  aria-invalid={error !== null}
                  aria-describedby={error ? codeErrorId : undefined}
                  className={`${fieldClass} text-center text-xl tracking-[0.35em]`}
                />
              </div>

              {error && (
                <p id={codeErrorId} role="alert" className="rounded-xl border border-red-400/40 bg-red-950/40 p-3 text-sm font-semibold text-red-200">
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={busy}
                className="h-12 w-full rounded-xl bg-cyan-btn text-base font-bold text-[#0b4468] shadow-[0_0_18px_rgba(53,214,246,0.35)] transition hover:brightness-110 focus-visible:outline-2 focus-visible:outline-white disabled:opacity-60"
              >
                {busy ? "Verifying…" : "Verify code"}
              </button>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-sm">
                <button
                  type="button"
                  onClick={onResend}
                  disabled={busy || resendSeconds > 0}
                  className="font-bold text-mint hover:underline focus-visible:outline-2 focus-visible:outline-sky-glow disabled:cursor-not-allowed disabled:text-white/50 disabled:no-underline"
                >
                  {resendSeconds > 0 ? `Resend code (${resendSeconds}s)` : "Resend code"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setIsConsumerDomain(false);
    setIsCompanyDomain(false);
                    setStep("change_email");
                    requestAnimationFrame(() => emailInputRef.current?.focus());
                  }}
                  className="font-bold text-sky-200 hover:underline focus-visible:outline-2 focus-visible:outline-sky-glow"
                >
                  Change email
                </button>
              </div>
            </>
          )}
        </form>
      )}

      {/* Step: Change email */}
      {step === "change_email" && (
        <form onSubmit={onChangeEmailSubmit} noValidate className="mt-4 space-y-3">
          <p className="text-sm text-white/85">
            Enter the corrected address. Your previous verification code will stop working.
          </p>
          <div>
            <label htmlFor={`${uid}-change-email`} className="mb-1 block text-sm font-semibold">
              {mode === "business" ? "New business email" : "New personal email"}
            </label>
            <input
              ref={emailInputRef}
              id={`${uid}-change-email`}
              type="email"
              inputMode="email"
              autoComplete="username"
              placeholder={mode === "business" ? "you@company.com" : "you@gmail.com"}
              value={emailInput}
              onChange={(e) => setEmailInput(e.target.value)}
              aria-invalid={error !== null}
              aria-describedby={error ? emailErrorId : undefined}
              className={fieldClass}
            />
          </div>

          {error && (
            <div id={emailErrorId} role="alert" className="rounded-xl border border-red-400/40 bg-red-950/40 p-3 text-sm font-semibold text-red-200">
              <p>{error}</p>
              {isConsumerDomain && (
                <div className="mt-2.5 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={handleUsePersonalMode}
                    className="rounded-lg bg-cyan-btn px-3 py-1.5 text-sm font-bold text-[#0b4468]"
                  >
                    Use Personal email
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsConsumerDomain(false);
    setIsCompanyDomain(false);
                      setError(null);
                      setEmailInput("");
                      emailInputRef.current?.focus();
                    }}
                    className="glass-btn rounded-lg px-3 py-1.5 text-sm font-bold text-white"
                  >
                    Enter a different work address
                  </button>
                </div>
              )}
            </div>
          )}

          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => {
                setError(null);
                setStep("enter_code");
              }}
              className="glass-btn h-12 flex-1 rounded-xl text-sm font-bold text-white"
            >
              Back
            </button>
            <button
              type="submit"
              disabled={busy}
              className="h-12 flex-1 rounded-xl bg-cyan-btn text-base font-bold text-[#0b4468] transition hover:brightness-110 disabled:opacity-60"
            >
              {busy ? "Sending…" : "Send new code"}
            </button>
          </div>
        </form>
      )}

      {/* Step: Choose a password (Create account) */}
      {step === "choose_password" && (
        <form onSubmit={onSignupPasswordSubmit} noValidate className="mt-4 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-400/20 px-2.5 py-1 text-sm font-bold text-emerald-200">
              <ShieldCheckIcon className="h-3.5 w-3.5" />
              {verifiedAs === "work_email" ? "Work email verified" : "Email verified"}
            </span>
            {companyInfo && (
              <span className="rounded-full bg-sky-400/20 px-2.5 py-1 text-sm font-bold text-sky-100">
                {companyInfo.title}
              </span>
            )}
          </div>

          {companyInfo?.subtitle && <p className="text-sm text-white/80">{companyInfo.subtitle}</p>}

          <div>
            <label htmlFor={`${uid}-new-pw`} className="mb-1 block text-sm font-semibold">
              Password
            </label>
            <div className="relative">
              <input
                id={`${uid}-new-pw`}
                type={showPassword ? "text" : "password"}
                autoComplete="new-password"
                placeholder="At least 15 characters"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                aria-invalid={error !== null}
                aria-describedby={`${uid}-pw-help${error ? ` ${passwordErrorId}` : ""}`}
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
            <p id={`${uid}-pw-help`} className="mt-1 text-[0.85rem] text-white/75">
              At least 15 characters; a passphrase of several words works well. ({password.length} characters)
            </p>
          </div>

          <div>
            <label htmlFor={`${uid}-display-name`} className="mb-1 block text-sm font-semibold">
              Display name <span className="text-white/60">(optional)</span>
            </label>
            <input
              id={`${uid}-display-name`}
              type="text"
              autoComplete="name"
              placeholder="Alex Rivera"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className={fieldClass}
            />
          </div>

          <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold select-none">
            <input
              type="checkbox"
              checked={remember}
              onChange={(e) => setRemember(e.target.checked)}
              className="h-4 w-4 cursor-pointer accent-[#35d6f6]"
            />
            Remember me
          </label>

          {error && (
            <div id={passwordErrorId} role="alert" className="rounded-xl border border-red-400/40 bg-red-950/40 p-3 text-sm font-semibold text-red-200">
              <p>{error}</p>
              {proofExpired && (
                <button
                  type="button"
                  onClick={handleRestartVerification}
                  className="mt-2 rounded-lg bg-cyan-btn px-3 py-1.5 text-sm font-bold text-[#0b4468]"
                >
                  Verify your email again
                </button>
              )}
            </div>
          )}

          <button
            type="submit"
            disabled={busy}
            className="h-12 w-full rounded-xl bg-cyan-btn text-base font-bold text-[#0b4468] shadow-[0_0_18px_rgba(53,214,246,0.35)] transition hover:brightness-110 disabled:opacity-60"
          >
            {busy ? "Creating account…" : "Create account"}
          </button>
        </form>
      )}

      {/* Step: Provider contact email verified -> complete provider signup */}
      {step === "provider_complete" && (
        <form onSubmit={onProviderCompleteSubmit} noValidate className="mt-4 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-400/20 px-2.5 py-1 text-sm font-bold text-emerald-200">
              <ShieldCheckIcon className="h-3.5 w-3.5" />
              {verifiedAs === "work_email" ? "Work email verified" : "Email verified"}
            </span>
            {companyInfo && (
              <span className="rounded-full bg-sky-400/20 px-2.5 py-1 text-sm font-bold text-sky-100">
                {companyInfo.title}
              </span>
            )}
          </div>
          {companyInfo?.subtitle && <p className="text-sm text-white/80">{companyInfo.subtitle}</p>}
          <div>
            <label htmlFor={`${uid}-prov-name`} className="mb-1 block text-sm font-semibold">
              Display name <span className="text-white/60">(optional)</span>
            </label>
            <input
              id={`${uid}-prov-name`}
              type="text"
              autoComplete="name"
              placeholder="Alex Rivera"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className={fieldClass}
            />
          </div>
          <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold select-none">
            <input
              type="checkbox"
              checked={remember}
              onChange={(e) => setRemember(e.target.checked)}
              className="h-4 w-4 cursor-pointer accent-[#35d6f6]"
            />
            Remember me
          </label>
          {error && (
            <div role="alert" className="rounded-xl border border-red-400/40 bg-red-950/40 p-3 text-sm font-semibold text-red-200">
              <p>{error}</p>
              {proofExpired && (
                <button
                  type="button"
                  onClick={handleRestartVerification}
                  className="mt-2 rounded-lg bg-cyan-btn px-3 py-1.5 text-sm font-bold text-[#0b4468]"
                >
                  Verify your email again
                </button>
              )}
            </div>
          )}
          <button
            type="submit"
            disabled={busy}
            className="h-12 w-full rounded-xl bg-cyan-btn text-base font-bold text-[#0b4468] shadow-[0_0_18px_rgba(53,214,246,0.35)] transition hover:brightness-110 disabled:opacity-60"
          >
            {busy ? "Finishing…" : "Continue to dashboard"}
          </button>
        </form>
      )}

      {/* Step: Verified (standalone Email verification button) */}
      {step === "verified" && (
        <div className="mt-4 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-400/20 px-3 py-1 text-sm font-bold text-emerald-200">
              <ShieldCheckIcon className="h-4 w-4" />
              {verifiedAs === "work_email" ? "Work email verified" : "Email verified"}
            </span>
          </div>

          {companyInfo && (
            <div className="glass-panel rounded-xl p-3">
              <p className="text-base font-bold text-white">{companyInfo.title}</p>
              {companyInfo.subtitle && <p className="mt-1 text-sm text-white/85">{companyInfo.subtitle}</p>}
            </div>
          )}

          <button
            type="button"
            onClick={onClose}
            className="h-12 w-full rounded-xl bg-cyan-btn text-base font-bold text-[#0b4468] transition hover:brightness-110"
          >
            Done
          </button>
        </div>
      )}
    </Modal>
  );
}
