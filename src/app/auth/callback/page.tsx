"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { finishDiscordSignIn } from "@/lib/client-auth/discord";
import { saveSession } from "@/lib/client-auth/store";
import { AuthFlowError } from "@/lib/client-auth/types";

/** Discord redirects back here with the token in the URL fragment. */
export default function DiscordCallback() {
  const router = useRouter();
  const started = useRef(false);

  useEffect(() => {
    // React runs effects twice in development; the fragment must be used only once.
    if (started.current) return;
    started.current = true;
    const hash = window.location.hash;
    // Remove the token from the address bar and history straight away.
    window.history.replaceState(null, "", window.location.pathname);

    finishDiscordSignIn(hash)
      .then(({ result, remember }) => {
        saveSession(result.user, result.expiresAt, remember);
        router.replace("/dashboard");
      })
      .catch((error: unknown) => {
        const code = error instanceof AuthFlowError && error.code === "cancelled" ? "AccessDenied" : "Callback";
        router.replace(`/?error=${code}&provider=discord`);
      });
  }, [router]);

  return (
    <main className="grid h-dvh place-items-center px-4 text-center">
      <p className="text-sm font-semibold text-white/80">Completing sign-in…</p>
    </main>
  );
}
