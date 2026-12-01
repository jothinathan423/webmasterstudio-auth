"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { useEffect, useState, type ComponentType } from "react";
import { Brand } from "@/components/Brand";
import { DiscordIcon, GitLabIcon, GoogleIcon, LogoutIcon, MicrosoftIcon, ShieldCheckIcon } from "@/components/icons";
import { getSessionUser, readSessionRaw, signOutUser, subscribeSession, type SessionUser } from "@/lib/client-auth";

const PROVIDER_LABEL: Record<SessionUser["provider"], string> = {
  google: "Google",
  microsoft: "Microsoft",
  gitlab: "GitLab",
  discord: "Discord",
  password: "Email and password",
};

const PROVIDER_ICON: Partial<Record<SessionUser["provider"], ComponentType<{ className?: string }>>> = {
  google: GoogleIcon,
  microsoft: MicrosoftIcon,
  gitlab: GitLabIcon,
  discord: DiscordIcon,
};

/** setTimeout cannot wait longer than about 24 days. */
const MAX_TIMER_MS = 2_000_000_000;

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

function formatDate(iso: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "Just now";
  return date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

function Avatar({ user }: { user: SessionUser }) {
  const [failed, setFailed] = useState(false);
  if (user.image && !failed) {
    return (
      <Image
        src={user.image}
        alt={`${user.name} profile picture`}
        width={160}
        height={160}
        unoptimized
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className="h-14 w-14 shrink-0 rounded-full border-2 border-line object-cover shadow-[0_0_18px_rgba(60,140,255,0.5)] md:h-20 md:w-20"
      />
    );
  }
  return (
    <div
      aria-hidden="true"
      className="grid h-14 w-14 shrink-0 place-items-center rounded-full bg-gradient-to-b from-[#58e3f8] to-[#2f7bff] text-lg font-extrabold text-[#04203a] shadow-[0_0_18px_rgba(60,140,255,0.5)] md:h-20 md:w-20 md:text-2xl"
    >
      {initials(user.name)}
    </div>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div className="glass-panel min-w-0 rounded-xl px-3 py-2 md:px-4 md:py-3">
      <dt className="text-[0.65rem] font-semibold tracking-wide text-white/70 uppercase md:text-xs">{label}</dt>
      <dd className="mt-0.5 truncate text-sm font-bold md:text-base" title={value}>
        {value}
      </dd>
    </div>
  );
}

export default function Dashboard() {
  const router = useRouter();
  const [user, setUser] = useState<SessionUser | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let redirected = false;

    /** Load the session; send the person to the sign-in page if there is none. */
    async function check(expiredMessage: boolean) {
      const current = await getSessionUser();
      if (!active) return;
      if (!current) {
        // Clearing an expired session notifies us again; redirect only once.
        if (redirected) return;
        redirected = true;
        setUser(null);
        router.replace(expiredMessage ? "/?error=SessionExpired" : "/");
        return;
      }
      setUser(current);
      setLoaded(true);
      // Next keeps this page's state between visits: a new sign-in must not
      // start with the buttons stuck on "Signing out…".
      setLeaving(false);
      // When the provider's token runs out, renew (Microsoft) or sign out cleanly.
      clearTimeout(timer);
      const end = current.expiresAt ? new Date(current.expiresAt).getTime() : null;
      if (end && Number.isFinite(end)) {
        timer = setTimeout(() => void check(true), Math.min(Math.max(end - Date.now(), 0) + 500, MAX_TIMER_MS));
      }
    }

    void check(false);

    // Signed out in another tab: follow it here.
    const unsubscribe = subscribeSession(() => {
      if (!readSessionRaw()) void check(false);
    });
    // Back button after signing out can show this page from the browser's cache.
    const onShow = (event: PageTransitionEvent) => {
      if (event.persisted) void check(false);
    };
    window.addEventListener("pageshow", onShow);

    return () => {
      active = false;
      clearTimeout(timer);
      unsubscribe();
      window.removeEventListener("pageshow", onShow);
    };
  }, [router]);

  async function onSignOut() {
    if (leaving) return;
    setLeaving(true);
    try {
      await signOutUser();
    } finally {
      // Even if the provider could not be reached, the local session is already gone.
      router.replace("/");
    }
  }

  const ProviderIcon = user ? PROVIDER_ICON[user.provider] : undefined;

  return (
    <main className="flex h-dvh flex-col overflow-y-auto px-3 py-3 md:px-8 md:py-6">
      <div className="m-auto w-full max-w-[44rem]">
        <header className="mb-3 flex items-center justify-between gap-3 md:mb-6">
          <Brand />
          {user && (
            <button
              type="button"
              onClick={onSignOut}
              disabled={leaving}
              aria-label="Sign out"
              className="glass-btn flex h-10 shrink-0 items-center gap-2 rounded-xl px-3 text-sm font-bold transition hover:border-white hover:brightness-125 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-sky-glow disabled:opacity-60 md:h-11 md:px-4"
            >
              <LogoutIcon className="h-4 w-4 md:h-5 md:w-5" />
              <span className="hidden sm:inline">{leaving ? "Signing out…" : "Sign out"}</span>
            </button>
          )}
        </header>

        <section className="glass-card rounded-3xl p-4 backdrop-blur-sm md:p-8" aria-live="polite">
          {!loaded || !user ? (
            <p className="py-10 text-center text-sm font-semibold text-white/80">Loading your profile…</p>
          ) : (
            <>
              <div className="flex items-center gap-3 md:gap-5">
                <Avatar user={user} />
                <div className="min-w-0">
                  <p className="flex items-center gap-1.5 text-xs font-semibold text-white/75 md:text-sm">
                    <span className="h-2 w-2 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.9)]" aria-hidden="true" />
                    Signed in
                  </p>
                  <h1 className="truncate text-xl font-extrabold tracking-[-0.03em] md:text-3xl">{user.name}</h1>
                  <p className="mt-0.5 flex min-w-0 items-center gap-1.5 text-xs font-medium text-white/90 md:text-sm">
                    <span className="truncate">{user.email ?? "No email shared by this provider"}</span>
                    {user.email && user.emailVerified !== null && (
                      <span
                        className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[0.65rem] font-bold md:text-xs ${
                          user.emailVerified ? "bg-emerald-400/20 text-emerald-200" : "bg-amber-400/20 text-amber-200"
                        }`}
                      >
                        <ShieldCheckIcon className="h-3 w-3" />
                        {user.emailVerified ? "Verified" : "Not verified"}
                      </span>
                    )}
                  </p>
                </div>
              </div>

              <dl className="mt-4 grid grid-cols-2 gap-2 md:mt-6 md:gap-3">
                <div className="glass-panel col-span-2 flex items-center gap-3 rounded-xl px-3 py-2 md:px-4 md:py-3">
                  {ProviderIcon && <ProviderIcon className="h-5 w-5 shrink-0 md:h-6 md:w-6" />}
                  <div className="min-w-0">
                    <dt className="text-[0.65rem] font-semibold tracking-wide text-white/70 uppercase md:text-xs">
                      Signed in with
                    </dt>
                    <dd className="truncate text-sm font-bold md:text-base">{PROVIDER_LABEL[user.provider]}</dd>
                  </div>
                </div>
                <Detail label="Username" value={user.username ?? "Not provided"} />
                <Detail label="Language" value={user.locale ?? "Not provided"} />
                <Detail label="Company" value={user.company ?? "No company yet"} />
                <Detail label="Role" value={user.role ?? "Awaiting approval"} />
                <Detail label="Provider user ID" value={user.id} />
                <Detail label="Login status" value="Active" />
                <Detail label="Signed in at" value={formatDate(user.signedInAt)} />
                <Detail label="Session ends" value={user.expiresAt ? formatDate(user.expiresAt) : "When you sign out"} />
              </dl>

              <button
                type="button"
                onClick={onSignOut}
                disabled={leaving}
                className="glass-btn mt-4 h-11 w-full rounded-xl text-sm font-bold transition hover:border-white hover:brightness-125 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-sky-glow disabled:opacity-60 md:mt-6 md:h-12 md:text-base"
              >
                {leaving ? "Signing out…" : "Sign out"}
              </button>
            </>
          )}
        </section>
      </div>
    </main>
  );
}
