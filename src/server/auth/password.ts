import crypto from "node:crypto";
import { hash, verify } from "@node-rs/argon2";
import { PASSWORD } from "../config";

/**
 * AUTH-06. Argon2id (the @node-rs/argon2 default, OWASP-recommended cost).
 * Password-only sign-in: at least 15 characters, up to 256, paste and password
 * managers allowed (nothing here restricts character types), and new passwords
 * are screened against a small built-in list plus the Pwned Passwords range API
 * (only the first 5 characters of the SHA-1 are sent, never the password).
 */

export type PasswordCheck = { ok: true } | { ok: false; code: "too_short" | "too_long" | "common" | "compromised"; message: string };

const COMMON = new Set(
  [
    "password", "passw0rd", "123456789012345", "1234567890123456", "qwertyuiopasdfg", "qwertyuiopasdfgh",
    "passwordpassword", "password123456789", "iloveyouiloveyou", "letmeinletmein1", "administrator123",
    "welcome1234567890", "changemechangeme", "webmasterstudio", "webmasterstudio123", "deftronic123456",
  ].map((p) => p.toLowerCase()),
);

/** NFKC so the same passphrase typed on different keyboards/devices matches (NIST guidance). */
const normalize = (password: string) => password.normalize("NFKC");

export async function checkNewPassword(password: string): Promise<PasswordCheck> {
  const pw = normalize(password);
  const length = [...pw].length;
  if (length < PASSWORD.min) {
    return { ok: false, code: "too_short", message: `Use at least ${PASSWORD.min} characters. A passphrase of several words works well.` };
  }
  if (length > PASSWORD.max) {
    return { ok: false, code: "too_long", message: `Use at most ${PASSWORD.max} characters.` };
  }
  if (COMMON.has(pw.toLowerCase()) || /^(.)\1+$/.test(pw)) {
    return { ok: false, code: "common", message: "That password is too common. Choose a longer, less predictable passphrase." };
  }
  if ((await isCompromised(pw)) === true) {
    return { ok: false, code: "compromised", message: "That password appears in a known data breach. Choose a different one." };
  }
  return { ok: true };
}

/** true = found in breaches, false = not found, null = could not check (offline). */
async function isCompromised(password: string): Promise<boolean | null> {
  if (process.env.PWNED_CHECK === "off") return null;
  try {
    const sha1 = crypto.createHash("sha1").update(password).digest("hex").toUpperCase();
    const prefix = sha1.slice(0, 5);
    const suffix = sha1.slice(5);
    const res = await fetch(`https://api.pwnedpasswords.com/range/${prefix}`, {
      headers: { "Add-Padding": "true" },
      signal: AbortSignal.timeout(2500),
      cache: "no-store",
    });
    if (!res.ok) return null;
    const body = await res.text();
    return body.split("\n").some((line) => {
      const [candidate, count] = line.trim().split(":");
      return candidate === suffix && Number(count) > 0;
    });
  } catch {
    return null; // fail open: a screening outage must not block sign-up
  }
}

export async function hashPassword(password: string): Promise<string> {
  return hash(normalize(password), { memoryCost: 19456, timeCost: 2, parallelism: 1 });
}

export async function verifyPassword(storedHash: string, password: string): Promise<boolean> {
  try {
    return await verify(storedHash, normalize(password));
  } catch {
    return false;
  }
}

/** Used when the account does not exist so the response time looks the same. */
let dummy: Promise<string> | undefined;
export async function burnPasswordCheck(password: string): Promise<void> {
  dummy ??= hashPassword("not-a-real-account-password-for-timing");
  await verifyPassword(await dummy, password);
}
