import crypto from "node:crypto";
import { all, newId, now, one, run } from "../db";
import { secret } from "../config";

/** Small security helpers shared by every auth module. */

export const sha256 = (value: string): string => crypto.createHash("sha256").update(value).digest("hex");

/** Keyed digest (HMAC) so a stolen database cannot be used to guess codes offline without the server secret. */
export const hmac = (value: string): string => crypto.createHmac("sha256", secret()).update(value).digest("hex");

export const randomToken = (bytes = 32): string => crypto.randomBytes(bytes).toString("base64url");

export function safeEqualHex(a: string, b: string): boolean {
  const x = Buffer.from(a, "hex");
  const y = Buffer.from(b, "hex");
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

/** Never log or store a raw IP: keep only a keyed hash for abuse analysis. */
export const ipHash = (ip: string): string => hmac(`ip|${ip}`).slice(0, 24);

/* ---------------- Rolling rate limits (OPS-01 / MAIL-01) ---------------- */

export type Limit = { limit: number; windowMs: number };

/**
 * Counts events for `key` inside the window and records one more if allowed.
 * Call it inside the caller's transaction when it must be atomic with other writes.
 * Because the events are keyed by address/source (not by code), resending or
 * issuing a new code can never reset the count.
 */
export function rateLimit(key: string, { limit, windowMs }: Limit): { allowed: boolean; retryAfterMs: number } {
  const t = now();
  const since = t - windowMs;
  const row = one<{ n: number; oldest: number | null }>(
    "SELECT COUNT(*) AS n, MIN(ts) AS oldest FROM rate_events WHERE key = ? AND ts > ?",
    key,
    since,
  );
  const n = row?.n ?? 0;
  if (n >= limit) {
    return { allowed: false, retryAfterMs: Math.max(1000, (row?.oldest ?? t) + windowMs - t) };
  }
  run("INSERT INTO rate_events (key, ts) VALUES (?, ?)", key, t);
  return { allowed: true, retryAfterMs: 0 };
}

export function pruneRateEvents(): void {
  run("DELETE FROM rate_events WHERE ts < ?", now() - 24 * 60 * 60_000);
}

/* ---------------- Audit log (OPS-03), redacted ---------------- */

const SENSITIVE = /pass|code|token|secret|cookie|session|csrf|link|digest|hash|authorization/i;

function redact(value: unknown, depth = 0): unknown {
  if (depth > 3) return "[deep]";
  if (Array.isArray(value)) return value.slice(0, 20).map((v) => redact(v, depth + 1));
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, SENSITIVE.test(k) ? "[redacted]" : redact(v, depth + 1)]),
    );
  }
  if (typeof value === "string" && value.length > 200) return `${value.slice(0, 200)}…`;
  return value;
}

export function audit(type: string, details: { userId?: string | null; ref?: string | null; ip?: string | null; meta?: Record<string, unknown> } = {}): string {
  const id = newId();
  run(
    "INSERT INTO audit_events (id, ts, type, user_id, ref, ip_hash, meta) VALUES (?, ?, ?, ?, ?, ?, ?)",
    id,
    now(),
    type,
    details.userId ?? null,
    details.ref ?? null,
    details.ip ? ipHash(details.ip) : null,
    JSON.stringify(redact(details.meta ?? {})),
  );
  return id;
}

export function recentAudit(limit = 50): { id: string; ts: number; type: string; user_id: string | null; ref: string | null; meta: string }[] {
  return all("SELECT id, ts, type, user_id, ref, meta FROM audit_events ORDER BY ts DESC LIMIT ?", limit);
}
