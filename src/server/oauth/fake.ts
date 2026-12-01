import crypto from "node:crypto";
import { exportJWK, generateKeyPair, SignJWT, type JWK } from "jose";
import { appUrl, isProd } from "../config";
import type { ProviderAdapter } from "./types";

/**
 * DEVELOPMENT ONLY. A tiny OpenID Connect provider so the engine (state, PKCE, nonce, signature,
 * issuer, audience, linking, sign-up) can be tested end to end without a real provider login.
 * Disabled unless OAUTH_FAKE=1 and never available in production.
 */

export const fakeEnabled = (): boolean => !isProd && process.env.OAUTH_FAKE === "1";
export const fakeIssuer = (): string => `${appUrl()}/api/dev/fake-idp`;

export const fakeAdapter: ProviderAdapter = {
  id: "fake",
  name: "Fake IdP (dev)",
  env: "FAKE",
  kind: "oidc",
  authorizeUrl: `${appUrl()}/api/dev/fake-idp/authorize`,
  tokenUrl: `${appUrl()}/api/dev/fake-idp/token`,
  jwksUri: `${appUrl()}/api/dev/fake-idp/jwks`,
  scopes: ["openid", "email", "profile"],
  clientAuth: "body",
  isValidIssuer: (iss) => iss === fakeIssuer(),
  toProfile: ({ claims }) => {
    const sub = typeof claims?.sub === "string" ? claims.sub : "";
    if (!sub) return null;
    return {
      subject: sub,
      email: typeof claims?.email === "string" ? claims.email : null,
      emailVerified: claims?.email_verified === true,
      displayName: typeof claims?.name === "string" ? claims.name : null,
    };
  },
};

type Issued = { clientId: string; redirectUri: string; challenge: string; nonce: string; claims: Record<string, unknown>; exp: number; used: boolean };
type Store = { codes: Map<string, Issued>; key?: Promise<{ privateKey: CryptoKey; jwk: JWK }> };
const g = globalThis as unknown as { __fakeIdp?: Store };
const store = (): Store => (g.__fakeIdp ??= { codes: new Map() });

async function signingKey() {
  const s = store();
  s.key ??= generateKeyPair("RS256", { extractable: true }).then(async ({ privateKey, publicKey }) => ({
    privateKey: privateKey as CryptoKey,
    jwk: { ...(await exportJWK(publicKey)), kid: "fake-1", alg: "RS256", use: "sig" },
  }));
  return s.key;
}

export async function jwks() {
  return { keys: [(await signingKey()).jwk] };
}

export function issueCode(i: Omit<Issued, "exp" | "used">): string {
  const code = crypto.randomBytes(24).toString("base64url");
  store().codes.set(code, { ...i, exp: Date.now() + 60_000, used: false });
  return code;
}

export async function redeem(args: { code: string; clientId: string; clientSecret: string; redirectUri: string; verifier: string }) {
  if (args.clientId !== process.env.OAUTH_FAKE_CLIENT_ID || args.clientSecret !== process.env.OAUTH_FAKE_CLIENT_SECRET) return null;
  const rec = store().codes.get(args.code);
  if (!rec || rec.used || rec.exp < Date.now() || rec.clientId !== args.clientId || rec.redirectUri !== args.redirectUri) return null;
  rec.used = true;
  const challenge = crypto.createHash("sha256").update(args.verifier).digest("base64url");
  if (challenge !== rec.challenge) return null;
  const { privateKey } = await signingKey();
  const now = Math.floor(Date.now() / 1000);
  const claims = { ...rec.claims };
  const issuer = typeof claims.__iss === "string" ? claims.__iss : fakeIssuer();
  const aud = typeof claims.__aud === "string" ? claims.__aud : args.clientId;
  delete claims.__iss;
  delete claims.__aud;
  const nonce = typeof claims.__nonce === "string" ? claims.__nonce : rec.nonce;
  delete claims.__nonce;
  const idToken = await new SignJWT({ ...claims, nonce })
    .setProtectedHeader({ alg: "RS256", kid: "fake-1" })
    .setIssuer(issuer)
    .setAudience(aud)
    .setIssuedAt(now)
    .setExpirationTime(now + 300)
    .sign(privateKey);
  return { access_token: crypto.randomBytes(16).toString("hex"), token_type: "Bearer", id_token: idToken };
}
