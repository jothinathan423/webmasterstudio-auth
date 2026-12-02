/** Central settings. The numbers are the brief's "proposed starting settings". */

export const CODE = {
  length: 6,
  ttlMs: 10 * 60_000, // valid for 10 minutes
  maxAttempts: 5, // per code
  resendDelayMs: 60_000, // 60 seconds between sends
} as const;

/** Rolling limits that a resend or a new code can never reset (keyed by address and by source). */
export const LIMITS = {
  sendPerAddress: { limit: 5, windowMs: 60 * 60_000 },
  sendPerSource: { limit: 20, windowMs: 60 * 60_000 },
  verifyPerAddress: { limit: 15, windowMs: 60 * 60_000 },
  verifyPerSource: { limit: 60, windowMs: 60 * 60_000 },
  signInPerAddress: { limit: 10, windowMs: 15 * 60_000 },
  signInPerSource: { limit: 40, windowMs: 15 * 60_000 },
  recoveryPerAddress: { limit: 3, windowMs: 60 * 60_000 },
  recoveryPerSource: { limit: 15, windowMs: 60 * 60_000 },
} as const;

/** OPS-01: idle and absolute limits for standard and remembered sessions. */
export const SESSION = {
  idleMs: 30 * 60_000,
  absoluteMs: 12 * 60 * 60_000,
  rememberIdleMs: 7 * 24 * 60 * 60_000,
  rememberAbsoluteMs: 30 * 24 * 60 * 60_000,
  freshAuthMs: 10 * 60_000, // "recent authentication" window for sensitive actions
} as const;

export const ENROLLMENT_TTL_MS = 60 * 60_000;
export const PROOF_TTL_MS = 15 * 60_000; // time allowed to choose a password after the mailbox is verified
export const RESET_TTL_MS = 30 * 60_000;
export const INVITATION_TTL_MS = 7 * 24 * 60 * 60_000;
export const DOMAIN_CHALLENGE_TTL_MS = 7 * 24 * 60 * 60_000;

export const PASSWORD = { min: 15, max: 256 } as const;

export const isProd = process.env.NODE_ENV === "production";

/**
 * Cookies are Secure (and use the __Host- prefix) in production. Browsers refuse Secure cookies over plain
 * http://, so a demo on a private network without a certificate needs INSECURE_COOKIES=1. Never set it on a real
 * deployment: use HTTPS instead.
 */
export const secureCookies = isProd && process.env.INSECURE_COOKIES !== "1";

/** Server-only secret used for keyed digests (codes, ip hashes). */
export function secret(): string {
  const value = process.env.AUTH_SECRET;
  if (!value || value.length < 16) throw new Error("AUTH_SECRET is missing or too short (use at least 16 random characters).");
  return value;
}

export function appUrl(): string {
  return (process.env.APP_URL || process.env.AUTH_URL || "http://localhost:3000").replace(/\/+$/, "");
}
