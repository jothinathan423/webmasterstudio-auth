"use client";

import { useEffect } from "react";

/**
 * Microsoft sign-in popup lands here. This tiny page hands the response back to
 * the window that opened the popup (MSAL's redirect bridge) and the popup closes.
 */
export default function MicrosoftRedirect() {
  useEffect(() => {
    import("@azure/msal-browser/redirect-bridge")
      .then((bridge) => bridge.broadcastResponseToMainFrame())
      .catch(() => {
        /* opened directly, nothing to hand back */
      });
  }, []);

  return (
    <main className="grid h-dvh place-items-center px-4 text-center">
      <p className="text-sm font-semibold text-white/80">Completing sign-in…</p>
    </main>
  );
}
