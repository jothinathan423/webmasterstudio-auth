"use client";

import { useRouter } from "next/navigation";
import { isConsumerMailbox, looksLikeEmail } from "@/lib/consumer-domains";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import {
  getAuthSession,
  getProviders,
  providerStartUrl,
  signIn,
  type EmailMode,
} from "@/lib/auth-client";
import {
  LIVE_PROVIDER_IDS,
  mergeServerProviders,
  providerName,
  providers as defaultProviders,
  type ProviderConfig,
} from "@/lib/providers";
import { EmailVerificationModal, type InitialEnrollment, type VerificationIntent } from "@/components/EmailVerificationModal";
import { ForgotPasswordModal } from "@/components/ForgotPasswordModal";
import { EyeIcon, ShieldCheckIcon } from "@/components/icons";
import { ProviderButton } from "@/components/ProviderButton";

const fieldClass =
  "glass-field h-10 w-full rounded-xl px-3.5 text-sm font-medium text-white placeholder:text-[#9db4de] md:h-11 md:px-4 md:text-base " +
  "outline-none transition focus:border-sky-glow focus:ring-4 focus:ring-sky-glow/25 aria-[invalid=true]:border-red-400";

function describeRedirectError(code: string, providerId: string): string {
  const name = providerName(providerId);
  switch (code) {
    case "access_denied":
    case "AccessDenied":
      return `Sign-in with ${name} was cancelled or access was denied.`;
    case "state_invalid":
      return `Your ${name} sign-in session expired or could not be verified. Please try again.`;
    case "provider_error":
    case "Callback":
      return `Something went wrong while signing in with ${name}. You can try again or sign in with email.`;
    case "link_required":
    case "OAuthAccountNotLinked":
      return "An account with this email already exists. Sign in with your usual method, then link this provider under Connected accounts.";
    case "not_configured":
    case "Configuration":
      return `Sign-in with ${name} is not set up yet. Please use another option.`;
    case "SessionExpired":
      return "Your session has ended. Please sign in again.";
    default:
      return "Sign-in could not be completed. Please try again.";
  }
}

export function LoginForm() {
  const router = useRouter();
  const uid = useId();
  const urlSearch = useRef<string | undefined>(undefined);

  // Personal is the default: it is listed first in the brief and most visitors are individuals.
  const [mode, setMode] = useState<EmailMode>("personal");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [remember, setRemember] = useState(true);

  const [providerList, setProviderList] = useState<ProviderConfig[]>(defaultProviders);
  const [busy, setBusy] = useState<"password" | string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [formInvalid, setFormInvalid] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const [verifyOpen, setVerifyOpen] = useState(false);
  const [verifyIntent, setVerifyIntent] = useState<VerificationIntent>("verify");
  const [initialEnrollment, setInitialEnrollment] = useState<InitialEnrollment | null>(null);
  const [forgotOpen, setForgotOpen] = useState(false);

  const emailId = `${uid}-email`;
  const passwordId = `${uid}-password`;
  const messageId = `${uid}-message`;

  // Load enabled providers + handle redirect query params + check existing session
  useEffect(() => {
    let active = true;

    getProviders().then((res) => {
      if (active && res.ok) {
        setProviderList(mergeServerProviders(res.providers));
      }
    });

    // Read query string params (U7: ?error=..., ?mode=..., ?verify=1&enrollment=...&masked=...).
    // Read them ONCE: React can run this effect twice (Strict Mode / cached page re-activation), and
    // the first run clears the address bar, so the second run would otherwise see nothing.
    if (urlSearch.current === undefined) urlSearch.current = window.location.search;
    const params = new URLSearchParams(urlSearch.current);
    const paramMode = params.get("mode");
    const paramError = params.get("error");
    const paramProvider = params.get("provider") ?? "";
    const paramVerify = params.get("verify");
    const paramEnrollment = params.get("enrollment");
    const paramMasked = params.get("masked");

    if (params.toString().length > 0) {
      window.history.replaceState(null, "", "/");
    }

    const frame = requestAnimationFrame(() => {
      if (paramMode === "personal" || paramMode === "business") {
        setMode(paramMode);
      }
      if (paramError) {
        setError(describeRedirectError(paramError, paramProvider));
      }
      if (paramVerify === "1" && paramEnrollment && paramMasked) {
        setInitialEnrollment({
          enrollmentId: paramEnrollment,
          maskedEmail: paramMasked,
          resendAfterSeconds: 60,
        });
        setVerifyIntent("provider_verify");
        setVerifyOpen(true);
      }
    });

    // Redirect to /dashboard if already signed in
    (async () => {
      const serverSession = await getAuthSession();
      if (active && serverSession.authenticated) {
        router.replace("/dashboard");
      }
    })();

    const onShow = (event: PageTransitionEvent) => {
      if (event.persisted) setBusy(null);
    };
    window.addEventListener("pageshow", onShow);

    return () => {
      active = false;
      cancelAnimationFrame(frame);
      window.removeEventListener("pageshow", onShow);
    };
  }, [router]);

  function handleModeChange(nextMode: EmailMode) {
    if (nextMode === mode) return;
    setMode(nextMode);
    // Keep typed email, discard any verification result/enrollment
    setInitialEnrollment(null);
    setError(null);
    setNotice(null);
    setFormInvalid(false);
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setNotice(null);
    setError(null);
    setFormInvalid(true);

    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setError("Enter your email address.");
      return;
    }
    if (!looksLikeEmail(trimmedEmail)) {
      setError("Enter a valid email address, like name@company.com.");
      return;
    }
    if (mode === "business" && isConsumerMailbox(trimmedEmail)) {
      setError("Business email needs a company address. Gmail, Outlook, iCloud and similar personal addresses go in Personal email: switch the tab above.");
      return;
    }
    if (!password) {
      setError("Enter your password.");
      return;
    }

    setFormInvalid(false);
    setBusy("password");
    const result = await signIn(trimmedEmail, password, remember, mode);
    setBusy(null);

    if (result.ok) {
      setEmail("");
      setPassword("");
      setShowPassword(false);
      router.push("/dashboard");
      return;
    }

    if (result.code === "company_domain") {
      setError(result.message ?? "This is a company address. Choose Business email to sign in with it.");
    } else if (result.code === "consumer_domain") {
      setError(result.message ?? "Business email needs a company address. Use Personal email for Gmail, Outlook or iCloud.");
    } else if (result.code === "invalid_credentials") {
      setError("Email or password is incorrect.");
    } else if (result.code === "rate_limited") {
      setError(`Too many sign-in attempts. Please wait ${result.retryAfterSeconds ?? 60} seconds and try again.`);
    } else if (result.code === "bad_request") {
      setError("Enter a valid email address and password.");
    } else {
      setError("Unable to reach the sign-in service. Please try again.");
    }
  }

  function handleProviderClick(provider: ProviderConfig) {
    setError(null);
    setFormInvalid(false);
    setNotice(null);

    if (!provider.connected || !LIVE_PROVIDER_IDS.has(provider.id)) {
      setError(`Not available yet — sign-in with ${provider.name} is not enabled. Please use another option.`);
      return;
    }

    setBusy(provider.id);
    window.location.assign(providerStartUrl(provider.id, { mode, returnTo: "/dashboard", remember }));
  }

  function openVerifyDialog(intent: VerificationIntent) {
    setError(null);
    setNotice(null);
    setInitialEnrollment(null);
    setVerifyIntent(intent);
    setVerifyOpen(true);
  }

  const visible = providerList.filter((p) => p.enabled);
  const primary = visible.filter((p) => p.group === "primary");
  const more = visible.filter((p) => p.group === "more");
  const message = error ?? notice;
  const disabled = busy !== null;

  return (
    <>
      <section
        aria-labelledby={`${uid}-title`}
        className="glass-card relative z-10 grid gap-4 rounded-3xl p-4 backdrop-blur-md md:grid-cols-[1fr_1px_1fr] md:gap-7 md:p-7 xl:grid-cols-[4fr_1px_5.4fr] xl:px-12 xl:py-6"
      >
        {/* Left: email + password */}
        <form onSubmit={onSubmit} noValidate className="min-w-0">
          <h1
            id={`${uid}-title`}
            className="text-2xl font-extrabold tracking-[-0.03em] [text-shadow:0_2px_12px_rgba(0,0,0,0.35)] md:text-3xl"
          >
            Sign in
          </h1>
          <p className="mt-1 text-xs font-semibold tracking-[-0.01em] text-white/95 md:text-sm">
            Enter your account details or use a provider below.
          </p>

          {/* Segmented control: Personal email | Business email */}
          <div
            role="group"
            aria-label="Email mode"
            className="mt-3 grid grid-cols-2 gap-1 rounded-xl border border-line/60 bg-[#07193f]/80 p-1 md:mt-4"
          >
            <button
              type="button"
              aria-pressed={mode === "personal"}
              onClick={() => handleModeChange("personal")}
              className={`rounded-lg py-1.5 text-xs font-bold transition focus-visible:outline-2 focus-visible:outline-sky-glow md:text-sm ${
                mode === "personal"
                  ? "bg-cyan-btn text-[#062b45] shadow-[0_0_12px_rgba(53,214,246,0.35)]"
                  : "text-white/80 hover:text-white"
              }`}
            >
              Personal email
            </button>
            <button
              type="button"
              aria-pressed={mode === "business"}
              onClick={() => handleModeChange("business")}
              className={`rounded-lg py-1.5 text-xs font-bold transition focus-visible:outline-2 focus-visible:outline-sky-glow md:text-sm ${
                mode === "business"
                  ? "bg-cyan-btn text-[#062b45] shadow-[0_0_12px_rgba(53,214,246,0.35)]"
                  : "text-white/80 hover:text-white"
              }`}
            >
              Business email
            </button>
          </div>
          <p className="mt-1.5 text-[0.7rem] leading-snug text-white/80 md:text-xs">
            {mode === "business"
              ? "Work inbox must match a verified company domain for workspace access."
              : "Use Gmail, Outlook, iCloud, or any personal mailbox."}
          </p>

          <label htmlFor={emailId} className="mt-2.5 mb-1 block text-xs font-semibold md:mt-3 md:text-sm">
            {mode === "business" ? "Business email" : "Personal email"}
          </label>
          <input
            id={emailId}
            type="email"
            inputMode="email"
            autoComplete="username"
            placeholder={mode === "business" ? "you@company.com" : "you@gmail.com"}
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              setInitialEnrollment(null);
            }}
            aria-invalid={formInvalid && error !== null && !email.trim().includes("@")}
            aria-describedby={message ? messageId : undefined}
            className={fieldClass}
          />

          <label htmlFor={passwordId} className="mt-2.5 mb-1 block text-xs font-semibold md:mt-3 md:text-sm">
            Password
          </label>
          <div className="relative">
            <input
              id={passwordId}
              type={showPassword ? "text" : "password"}
              autoComplete="current-password"
              placeholder="Enter your password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className={`${fieldClass} pr-11`}
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              aria-label={showPassword ? "Hide password" : "Show password"}
              aria-pressed={showPassword}
              className="absolute top-1/2 right-1 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-lg text-white/90 transition hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-sky-glow md:right-1.5"
            >
              <EyeIcon off={showPassword} className="h-4 w-4 md:h-5 md:w-5" />
            </button>
          </div>

          <div className="mt-2.5 mb-3 flex items-center justify-between gap-x-3 text-xs md:mt-3 md:mb-4 md:text-sm">
            <label className="flex cursor-pointer items-center gap-2 font-semibold select-none">
              <input
                type="checkbox"
                checked={remember}
                onChange={(e) => setRemember(e.target.checked)}
                className="h-4 w-4 cursor-pointer appearance-none rounded-[5px] border-[1.5px] border-line bg-[#0f2a5e] transition checked:border-cyan-btn checked:bg-cyan-btn md:h-5 md:w-5
                  checked:bg-[url('data:image/svg+xml;utf8,<svg%20xmlns=%22http://www.w3.org/2000/svg%22%20viewBox=%220%200%2020%2020%22><path%20d=%22M5%2010.5l3.2%203.2L15%206.8%22%20fill=%22none%22%20stroke=%22%23031230%22%20stroke-width=%222.6%22%20stroke-linecap=%22round%22%20stroke-linejoin=%22round%22/></svg>')]
                  focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-glow"
              />
              Remember me
            </label>
            <button
              type="button"
              onClick={() => setForgotOpen(true)}
              className="font-bold text-mint hover:underline focus-visible:outline-2 focus-visible:outline-sky-glow"
            >
              Forgot password?
            </button>
          </div>

          <button
            type="submit"
            disabled={disabled}
            className="h-11 w-full rounded-xl bg-cyan-btn text-base font-medium text-[#0b4468] md:h-12 md:text-lg
              shadow-[0_0_22px_rgba(53,214,246,0.4)] transition hover:brightness-110 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-white
              disabled:cursor-not-allowed disabled:opacity-70"
          >
            {busy === "password" ? "Signing in…" : "Sign in"}
          </button>

          {/* Compact Email verification + Create account row */}
          <div className="mt-2.5 flex items-center justify-between gap-2 md:mt-3">
            <div className="group relative">
              <button
                type="button"
                disabled={disabled}
                onClick={() => openVerifyDialog("verify")}
                aria-describedby={`${uid}-tip-verify`}
                className="glass-panel inline-flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-bold text-white transition hover:border-white hover:brightness-115 focus-visible:outline-2 focus-visible:outline-sky-glow disabled:opacity-60"
              >
                <ShieldCheckIcon className="h-4 w-4 shrink-0 text-sky-glow" />
                Email verification
              </button>
              <span
                id={`${uid}-tip-verify`}
                role="tooltip"
                className="pointer-events-none invisible absolute bottom-full left-0 z-30 mb-2 w-72 rounded-xl border border-line/70 bg-[#07193f] p-3.5 text-xs leading-snug font-semibold text-white opacity-0 shadow-[0_8px_24px_rgba(0,0,0,0.5)] transition group-focus-within:visible group-focus-within:opacity-100 group-hover:visible group-hover:opacity-100"
              >
                <span className="flex items-center gap-2 text-sm font-extrabold text-emerald-300">
                  <ShieldCheckIcon className="h-5 w-5 shrink-0" />
                  Prove this email is yours
                </span>
                <span className="mt-2 block text-white/90">
                  We send a 6-digit code to the address. Enter it and you get a green{" "}
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-400/20 px-2 py-0.5 text-[0.7rem] font-bold text-emerald-200">
                    <ShieldCheckIcon className="h-3 w-3" />
                    Email verified
                  </span>{" "}
                  badge.
                </span>
                <span className="mt-2 block text-white/90">
                  Use it to check that your inbox works and, for a company address, to see if the company is registered.
                </span>
                <span className="mt-2 block text-white/70">It does not create an account or sign you in.</span>
              </span>
            </div>
            <div className="group relative">
              <button
                type="button"
                disabled={disabled}
                onClick={() => openVerifyDialog("signup")}
                aria-describedby={`${uid}-tip-signup`}
                className="rounded-xl px-3 py-2 text-xs font-bold text-mint transition hover:bg-white/10 hover:underline focus-visible:outline-2 focus-visible:outline-sky-glow disabled:opacity-60 md:text-sm"
              >
                Create account
              </button>
              <span
                id={`${uid}-tip-signup`}
                role="tooltip"
                className="pointer-events-none invisible absolute right-0 bottom-full z-30 mb-2 w-64 rounded-xl border border-line/70 bg-[#07193f] p-3 text-xs leading-snug font-semibold text-white opacity-0 shadow-[0_8px_24px_rgba(0,0,0,0.5)] transition group-focus-within:visible group-focus-within:opacity-100 group-hover:visible group-hover:opacity-100"
              >
                New here? We send a 6-digit code to confirm your email, then you choose a password and your account is created.
              </span>
            </div>
          </div>

          {message && (
            <p
              id={messageId}
              role={error ? "alert" : "status"}
              aria-live="polite"
              className={`mt-2 text-xs leading-snug font-semibold ${error ? "text-red-300" : "text-sky-200"}`}
            >
              {message}
            </p>
          )}
        </form>

        <div
          aria-hidden="true"
          className="h-px w-full bg-gradient-to-r from-transparent via-[#5b8fe0]/70 to-transparent md:h-full md:w-px md:bg-gradient-to-b"
        />

        {/* Right: providers */}
        <div className="flex min-w-0 flex-col justify-center">
          <h2 className="mb-3 text-lg font-extrabold tracking-[-0.03em] [text-shadow:0_2px_12px_rgba(0,0,0,0.35)] md:mb-4 md:text-[1.75rem]">
            Continue with an account
          </h2>
          <div className="grid grid-cols-2 gap-2.5 md:gap-3">
            {primary.map((p) => (
              <ProviderButton key={p.id} provider={p} size="large" busy={busy === p.id} locked={disabled} onSelect={handleProviderClick} />
            ))}
          </div>

          {more.length > 0 && (
            <>
              <div className="my-3 flex items-center gap-3 md:my-3.5" role="separator" aria-label="More options">
                <span aria-hidden="true" className="h-px flex-1 bg-gradient-to-r from-transparent to-[#6fa8f0]/70" />
                <span className="text-[0.7rem] font-bold tracking-[-0.01em] text-white/90 md:text-sm">More options</span>
                <span aria-hidden="true" className="h-px flex-1 bg-gradient-to-l from-transparent to-[#6fa8f0]/70" />
              </div>

              <div className="grid grid-cols-3 gap-2 md:gap-2">
                {more.map((p) => (
                  <ProviderButton key={p.id} provider={p} size="compact" busy={busy === p.id} locked={disabled} onSelect={handleProviderClick} />
                ))}
              </div>
            </>
          )}
        </div>
      </section>

      <EmailVerificationModal
        open={verifyOpen}
        onClose={() => setVerifyOpen(false)}
        initialEmail={email}
        initialMode={mode}
        intent={verifyIntent}
        initialEnrollment={initialEnrollment}
        onSwitchToPersonal={() => setMode("personal")}
        onSwitchToBusiness={() => setMode("business")}
      />

      <ForgotPasswordModal
        open={forgotOpen}
        onClose={() => setForgotOpen(false)}
        initialEmail={email}
      />
    </>
  );
}
