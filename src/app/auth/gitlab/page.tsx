"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { finishGitLabSignIn } from "@/lib/client-auth/gitlab";
import { saveSession } from "@/lib/client-auth/store";
import { AuthFlowError } from "@/lib/client-auth/types";

/** GitLab redirects back here with ?code=...&state=... (authorization code + PKCE). */
export default function GitLabCallback() {
  const router = useRouter();
  const started = useRef(false);

  useEffect(() => {
    // React runs effects twice in development; the code can be used only once.
    if (started.current) return;
    started.current = true;
    const search = window.location.search;
    // Remove the one-time code from the address bar and history straight away.
    window.history.replaceState(null, "", window.location.pathname);

    finishGitLabSignIn(search)
      .then(({ result, remember }) => {
        saveSession(result.user, result.expiresAt, remember);
        router.replace("/dashboard");
      })
      .catch((error: unknown) => {
        const code = error instanceof AuthFlowError && error.code === "cancelled" ? "AccessDenied" : "Callback";
        router.replace(`/?error=${code}&provider=gitlab`);
      });
  }, [router]);

  return (
    <main className="grid h-dvh place-items-center px-4 text-center">
      <p className="text-sm font-semibold text-white/80" role="status">
        Completing sign-in…
      </p>
    </main>
  );
}
