import type { SessionUser } from "./types";

/**
 * Keeps the signed-in PROFILE (name, email, picture, ids) in the browser so a
 * page refresh does not log the person out.
 *
 * Never stored here: access tokens or ID tokens. Google's token lives only in
 * memory; Microsoft's tokens are held by MSAL in sessionStorage; Discord's
 * token is used once and dropped.
 *
 * This is display data for a demo. It can be edited by the user in the browser
 * dev tools, so it must never be used to protect private data.
 */

const KEY = "wms.profile";

type Stored = { user: SessionUser; expiresAt: number };

const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function subscribeSession(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY) listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

/** Raw stored string (a stable value for useSyncExternalStore). */
export function readSessionRaw(): string | null {
  try {
    return window.localStorage.getItem(KEY) ?? window.sessionStorage.getItem(KEY);
  } catch {
    return null;
  }
}

/** A half-written, corrupted or hand-edited entry must never be treated as a login. */
function parse(raw: string | null): Stored | null {
  if (!raw) return null;
  try {
    const data = JSON.parse(raw) as Stored;
    const user = data?.user as Partial<SessionUser> | undefined;
    if (
      !user ||
      typeof user.id !== "string" ||
      !user.id ||
      typeof user.name !== "string" ||
      typeof user.provider !== "string" ||
      typeof data.expiresAt !== "number" ||
      !Number.isFinite(data.expiresAt)
    ) {
      return null;
    }
    return data;
  } catch {
    return null;
  }
}

export type StoredSession = { user: SessionUser; expiresAt: number; expired: boolean };

export function readStoredSession(): StoredSession | null {
  const raw = readSessionRaw();
  const data = parse(raw);
  if (!data) {
    // Something is stored but unusable: remove it so it cannot cause a redirect loop.
    if (raw) clearSession();
    return null;
  }
  return { ...data, expired: Date.now() >= data.expiresAt };
}

/** Parse the raw string into a user, or null if missing / expired. */
export function parseSessionRaw(raw: string | null): SessionUser | null {
  const data = parse(raw);
  if (!data || Date.now() >= data.expiresAt) return null;
  return data.user;
}

export function saveSession(user: SessionUser, expiresAt: number, remember: boolean): void {
  const stored: Stored = { user: { ...user, expiresAt: new Date(expiresAt).toISOString() }, expiresAt };
  try {
    window.localStorage.removeItem(KEY);
    window.sessionStorage.removeItem(KEY);
    // "Remember me" keeps the profile across browser restarts, otherwise it lasts for the tab.
    (remember ? window.localStorage : window.sessionStorage).setItem(KEY, JSON.stringify(stored));
  } catch {
    /* storage blocked: the sign-in still works for this page view */
  }
  emit();
}

export function clearSession(): void {
  try {
    window.localStorage.removeItem(KEY);
    window.sessionStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
  emit();
}
