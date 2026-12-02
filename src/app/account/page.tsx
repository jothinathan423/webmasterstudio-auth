"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/**
 * The provider-linking flow returns here (/account?linked=… or /account?link_error=…).
 * Go on to the dashboard and keep the query string, so the dashboard can show the result.
 */
export default function AccountRedirectPage() {
  const router = useRouter();
  useEffect(() => {
    router.replace(`/dashboard${window.location.search}`);
  }, [router]);
  return null;
}
