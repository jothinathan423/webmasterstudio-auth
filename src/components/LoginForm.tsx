"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useState, useSyncExternalStore, type FormEvent } from "react";
import { EyeIcon, ShieldCheckIcon } from "@/components/icons";
import {
  describeAuthFlowError,
  getSessionUser,
  isValidEmail,
  preloadAuth,
  signInWithPassword,
  signInWithProvider,
  type ProviderId,
} from "@/lib/client-auth";
import { ProviderButton } from "@/components/ProviderButton";
import { providerName, providers, type ProviderConfig } from "@/lib/providers";

const fieldClass =
  "glass-field h-11 w-full rounded-xl px-3.5 text-sm font-medium text-white placeholder:text-[#9db4de] md:h-12 md:px-4 md:text-base " +
  "outline-none transition focus:border-sky-glow focus:ring-4 focus:ring-sky-glow/25 aria-[invalid=true]:border-red-400";

/** Turn the backend's /?error=<code>&provider=<id> redirect into a friendly message. */
function describeAuthError(search: string): string | null {
  const params = new URLSearchParams(search);
  const code = params.get("error");
  if (!code) return null;
  const provider = providerName(params.get("provider") ?? "");
  switch (code) {
    case "AccessDenied":
      return `Sign-in with ${provider} was cancelled or access was denied.`;
    case "OAuthAccountNotLinked":
      return "This email is already linked to a different sign-in method. Please sign in with the method you used first.";
    case "Configuration":
      return `Sign-in with ${provider} is not set up yet. Please use another option.`;
    case "Callback":
      return `Something went wrong while signing in with ${provider}. Please try again.`;
    case "SessionExpired":
      return "Your session has ended. Please sign in again.";
    default:
      return "Sign-in failed. Please try again.";
  }
}

const noopSubscribe = () => () => {};
const readSearch = () => window.location.search;

const visible = providers.filter((p) => p.enabled);
const primary = visible.filter((p) => p.group === "primary");
const more = visible.filter((p) => p.group === "more");

export function LoginForm() {
  const router = useRouter();
  const uid = useId();
  // Read the redirect error straight from the address bar (no Suspense needed).
  const search = useSyncExternalStore(noopSubscribe, readSearch, () => "");
  const [urlErrorSeen, setUrlErrorSeen] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [remember, setRemember] = useState(true);
  const [busy, setBusy] = useState<"password" | ProviderId | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Only form validation errors mark the email field invalid, not provider errors.
  const [formInvalid, setFormInvalid] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const emailId = `${uid}-email`;
  const passwordId = `${uid}-password`;
  const messageId = `${uid}-message`;

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setNotice(null);
    setUrlErrorSeen(true);
    setFormInvalid(true);
    if (!isValidEmail(email)) {
      setError("Enter a valid business email address.");
      return;
    }
    if (!password) {
      setError("Enter your password.");
      return;
    }
    setError(null);
    setFormInvalid(false);
    setBusy("password");
    const result = await signInWithPassword(email, password, remember);
    if (result.ok) {
      // Next keeps this page's state alive after navigating away, so reset it
      // (otherwise the previous person's email is still there after sign-out).
      setEmail("");
      setPassword("");
      setShowPassword(false);
      setBusy(null);
      router.push("/dashboard");
      return;
    }
    setError(result.message);
    setBusy(null);
  }

  async function onProvider({ id, name, connected }: ProviderConfig) {
    setError(null);
    setFormInvalid(false);
    setNotice(null);
    setUrlErrorSeen(true);
    if (!connected) {
      // Shown on the card but no sign-in flow exists yet: say so, never fake a session.
      setError(`Sign-in with ${name} is not set up yet. Please use another option.`);
      return;
    }
    setBusy(id);
    try {
      // Google / Microsoft: a popup, resolves when signed in.
      // Discord: redirects the whole page and never resolves here.
      await signInWithProvider(id, { remember });
      setEmail("");
      setPassword("");
      setBusy(null);
      router.push("/dashboard");
    } catch (failure) {
      setError(describeAuthFlowError(failure));
      setBusy(null);
    }
  }

  useEffect(() => {
    // Load the Google / Microsoft libraries early so the popup opens instantly on click.
    preloadAuth();
    // Already signed in (for example after a refresh)? Go straight to the dashboard.
    let active = true;
    getSessionUser().then((current) => {
      if (active && current) router.replace("/dashboard");
    });
    // Coming back with the browser Back button restores this page from cache with
    // the buttons still "connecting", so reset them.
    const onShow = (event: PageTransitionEvent) => {
      if (event.persisted) setBusy(null);
    };
    window.addEventListener("pageshow", onShow);
    return () => {
      active = false;
      window.removeEventListener("pageshow", onShow);
    };
  }, [router]);

  function onForgot() {
    setError(null);
    setNotice(
      isValidEmail(email)
        ? "If an account exists for that address, a password reset link has been sent."
        : "Enter your email above, then select Forgot password? again.",
    );
  }

  const urlError = urlErrorSeen ? null : describeAuthError(search);
  const message = error ?? notice ?? urlError;
  const disabled = busy !== null;

  return (
    <section
      aria-labelledby={`${uid}-title`}
      className="glass-card relative z-10 grid gap-4 rounded-3xl p-4 backdrop-blur-md md:grid-cols-[1fr_1px_1fr] md:gap-8 md:p-8"
    >
      {/* Left: email + password */}
      <form onSubmit={onSubmit} noValidate className="min-w-0">
        <h1
          id={`${uid}-title`}
          className="text-2xl font-extrabold tracking-[-0.03em] [text-shadow:0_2px_12px_rgba(0,0,0,0.35)] md:text-4xl"
        >
          Sign in
        </h1>
        <p className="mt-1 text-xs font-semibold tracking-[-0.01em] text-white/95 md:mt-2 md:text-sm">
          Enter your account details or use a provider below.
        </p>

        <label htmlFor={emailId} className="mt-3 mb-1 block text-xs font-semibold md:mt-5 md:mb-1.5 md:text-sm">
          Business email
        </label>
        <input
          id={emailId}
          type="email"
          inputMode="email"
          autoComplete="username"
          placeholder="you@company.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          aria-invalid={formInvalid && error !== null && !isValidEmail(email)}
          aria-describedby={message ? messageId : undefined}
          className={fieldClass}
        />

        <label htmlFor={passwordId} className="mt-3 mb-1 block text-xs font-semibold md:mt-4 md:mb-1.5 md:text-sm">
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
            className="absolute top-1/2 right-1 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-lg text-white/90 transition hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-sky-glow md:right-1.5 md:h-10 md:w-10"
          >
            <EyeIcon off={showPassword} className="h-4 w-4 md:h-5 md:w-5" />
          </button>
        </div>

        <div className="mt-3 mb-3 flex items-center justify-between gap-x-3 text-xs md:mt-4 md:mb-5 md:text-sm">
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
            onClick={onForgot}
            className="font-bold text-mint hover:underline focus-visible:outline-2 focus-visible:outline-sky-glow"
          >
            Forgot password?
          </button>
        </div>

        <button
          type="submit"
          disabled={disabled}
          className="h-11 w-full rounded-xl bg-cyan-btn text-base font-medium text-[#0b4468] md:h-[3.25rem] md:text-lg
            shadow-[0_0_22px_rgba(53,214,246,0.4)] transition hover:brightness-110 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-white
            disabled:cursor-not-allowed disabled:opacity-70"
        >
          {busy === "password" ? "Signing in…" : "Sign in"}
        </button>

        <div className="glass-panel mt-3 flex items-start gap-3 rounded-2xl p-3 md:mt-5 md:gap-4 md:p-4">
          <ShieldCheckIcon className="mt-0.5 h-7 w-7 shrink-0 text-white md:h-9 md:w-9" />
          <div>
            <p className="text-sm font-bold md:text-base">Business email verification</p>
            <p className="mt-0.5 text-[0.7rem] leading-snug font-semibold tracking-[-0.01em] text-white/90 md:mt-1 md:text-[0.8rem]">
              Confirm your inbox with a code. Your email must match a verified company domain.
            </p>
          </div>
        </div>

        {/* One fixed slot: shows a message when there is one, otherwise the demo hint */}
        {message ? (
          <p
            id={messageId}
            role={error || urlError ? "alert" : "status"}
            aria-live="polite"
            className={`mt-2 text-[0.72rem] leading-snug font-semibold md:mt-3 md:text-xs ${error || urlError ? "text-red-300" : "text-sky-200"}`}
          >
            {message}
          </p>
        ) : (
          <p className="mt-2 text-[0.68rem] leading-snug text-white/75 md:mt-3 md:text-xs">
            Demo login: <span className="font-semibold text-white/90">alex@deftronic.org</span> /{" "}
            <span className="font-semibold text-white/90">Demo@12345</span>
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
            <ProviderButton key={p.id} provider={p} size="large" busy={busy === p.id} locked={disabled} onSelect={onProvider} />
          ))}
        </div>

        <div className="my-3 flex items-center gap-3 md:my-4" role="separator" aria-label="More options">
          <span aria-hidden="true" className="h-px flex-1 bg-gradient-to-r from-transparent to-[#6fa8f0]/70" />
          <span className="text-[0.7rem] font-bold tracking-[-0.01em] text-white/90 md:text-sm">More options</span>
          <span aria-hidden="true" className="h-px flex-1 bg-gradient-to-l from-transparent to-[#6fa8f0]/70" />
        </div>

        <div className="grid grid-cols-3 gap-2 md:gap-2.5">
          {more.map((p) => (
            <ProviderButton key={p.id} provider={p} size="compact" busy={busy === p.id} locked={disabled} onSelect={onProvider} />
          ))}
        </div>
      </div>
    </section>
  );
}
