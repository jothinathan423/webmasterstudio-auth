import assert from "node:assert/strict";

export const BASE_URL = process.env.QA_BASE_URL || "http://localhost:3000";

let seq = 0;

/** Generate a unique email address for a test run so repeated runs never collide. */
export function uniqueEmail(prefix = "qa", domain = "example.com") {
  seq += 1;
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}.${Date.now()}.${seq}.${rand}@${domain}`;
}

/** Generate a random 10.x.y.z IP for X-Forwarded-For so parallel tests do not share IP rate limits. */
export function randomIp() {
  const b = Math.floor(Math.random() * 250) + 1;
  const c = Math.floor(Math.random() * 250) + 1;
  const d = Math.floor(Math.random() * 250) + 1;
  return `10.${b}.${c}.${d}`;
}

/** Generate a valid >=15-char passphrase. */
export function uniquePassword(prefix = "correct horse battery staple") {
  seq += 1;
  return `${prefix} ${Date.now()}-${seq}-${Math.random().toString(36).slice(2, 7)}`;
}

export class HttpClient {
  constructor({ ip = randomIp(), origin = BASE_URL } = {}) {
    this.ip = ip;
    this.origin = origin;
    this.jar = new Map();
    this.cookieFlags = new Map();
  }

  async call(method, path, body, extra = {}) {
    const headers = {
      Origin: this.origin,
      "X-Forwarded-For": this.ip,
      ...(extra.headers || {}),
    };

    const hasExplicitContentType = Object.keys(headers).some(
      (k) => k.toLowerCase() === "content-type",
    );

    let rawBody;
    if (body !== undefined) {
      if (!hasExplicitContentType) {
        headers["Content-Type"] = "application/json";
        rawBody = JSON.stringify(body);
      } else {
        const ct = Object.entries(headers).find(
          ([k]) => k.toLowerCase() === "content-type",
        )?.[1];
        if (typeof body === "string") {
          rawBody = body;
        } else if (ct && ct.toLowerCase().includes("application/json")) {
          rawBody = JSON.stringify(body);
        } else {
          rawBody = String(body);
        }
      }
    }

    if (this.jar.size > 0) {
      headers.Cookie = [...this.jar.entries()]
        .map(([k, v]) => `${k}=${v}`)
        .join("; ");
    }

    const res = await fetch(BASE_URL + path, {
      method,
      headers,
      body: rawBody,
      redirect: "manual",
    });

    const setCookies = res.headers.getSetCookie?.() ?? [];
    for (const c of setCookies) {
      const parts = c.split(";").map((p) => p.trim());
      const [pair, ...attrs] = parts;
      const eq = pair.indexOf("=");
      const k = eq >= 0 ? pair.slice(0, eq) : pair;
      const v = eq >= 0 ? pair.slice(eq + 1) : "";
      if (/Max-Age=0|expires=Thu, 01 Jan 1970/i.test(c) || v === "") {
        this.jar.delete(k);
        this.cookieFlags.delete(k);
      } else {
        this.jar.set(k, v);
        this.cookieFlags.set(k, { raw: c, attrs });
      }
    }

    const text = await res.text();
    let data = null;
    try {
      data = JSON.parse(text);
    } catch {
      // non-JSON response
    }

    return { status: res.status, data, text, headers: res.headers, setCookies };
  }

  get(path, extra) {
    return this.call("GET", path, undefined, extra);
  }

  post(path, body, extra) {
    return this.call("POST", path, body, extra);
  }
}

/** Read dev outbox messages (newest first). */
export async function getOutbox() {
  const client = new HttpClient();
  const res = await client.get("/api/dev/outbox");
  assert.equal(res.status, 200, `Expected 200 from /api/dev/outbox, got ${res.status}`);
  assert.equal(res.data?.ok, true);
  return res.data.messages;
}

/** Find the newest email matching `to` and `kind`, retrying briefly if needed. */
export async function findMail(to, kind, retries = 5) {
  for (let i = 0; i < retries; i++) {
    const messages = await getOutbox();
    const match = messages.find((m) => m.to === to && (!kind || m.kind === kind));
    if (match) return match;
    await new Promise((r) => setTimeout(r, 50));
  }
  return null;
}

/** Extract the 6-digit verification code from the newest verify_code email for `to`. */
export async function codeFor(to, kind = "verify_code") {
  const mail = await findMail(to, kind);
  if (!mail) return null;
  return mail.text.match(/\b(\d{6})\b/)?.[1] ?? null;
}

/** Extract reset token from the newest password_reset email for `to`. */
export async function resetTokenFor(to) {
  const mail = await findMail(to, "password_reset");
  if (!mail) return null;
  return mail.text.match(/token=([\w-]+)/)?.[1] ?? null;
}
