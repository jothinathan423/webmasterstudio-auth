import seed from "@/data/users.json";
import { saveSession } from "./store";
import { normalizeEmail, type SessionUser } from "./types";

/**
 * DEMO ONLY: checks the typed email and password against the sample users in
 * src/data/users.json, in the browser. Passwords are plain text in that file on
 * purpose. This is not real authentication and must never be used in production.
 */

type SeedUser = {
  id: string;
  name: string;
  email: string;
  password?: string;
  company: string | null;
  role: string | null;
};

const EIGHT_HOURS = 8 * 60 * 60 * 1000;

export async function signInWithPasswordDemo(
  email: string,
  password: string,
  remember: boolean,
): Promise<{ ok: true } | { ok: false; message: string }> {
  await new Promise((resolve) => setTimeout(resolve, 500));
  const wanted = normalizeEmail(email);
  const match = (seed.users as SeedUser[]).find((u) => normalizeEmail(u.email) === wanted);
  // One neutral message, so the form never reveals whether an address exists.
  if (!match || !match.password || match.password !== password) {
    return { ok: false, message: "Invalid email or password." };
  }
  const user: SessionUser = {
    id: match.id,
    name: match.name,
    email: match.email,
    emailVerified: true,
    image: null,
    provider: "password",
    username: null,
    locale: null,
    company: match.company,
    role: match.role,
    signedInAt: new Date().toISOString(),
    expiresAt: null,
  };
  saveSession(user, Date.now() + EIGHT_HOURS, remember);
  return { ok: true };
}
