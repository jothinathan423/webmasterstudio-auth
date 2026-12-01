# Prompt for Antigravity: OAuth for the 4 configured providers (Google, Microsoft, GitLab, Discord)

Read `HANDOFF_AUTH.md` first. Same rules as before: never `git add -A`, `git stash`, `git checkout`, `git reset`; do not start a second dev server (http://localhost:3000 is running); never print or open `.env.local` values; use Chrome DevTools only when needed (`evaluate_script` first, screenshots only for final confirmation).

Claude is building the OAuth engine (state, PKCE, nonce, token exchange, ID-token check, account linking, sessions) in `src/server/oauth/*.ts` and `src/app/api/auth/oauth/**`. You do TWO things in parallel. Do not touch those engine files.

## Part 1: the four provider adapters (you own `src/server/oauth/providers/**`)

Create `google.ts`, `microsoft.ts`, `gitlab.ts`, `discord.ts`, each exporting one `ProviderAdapter` (type in `src/server/oauth/types.ts`; read its comments, they are binding). Also `index.ts` exporting `export const ADAPTERS: Record<ProviderId, ProviderAdapter>`.
Use only the official provider documentation (open it, do not guess endpoints) and cite the doc URL in a comment at the top of each file.

- **Google**: OIDC. Authorize `https://accounts.google.com/o/oauth2/v2/auth`, token `https://oauth2.googleapis.com/token`, JWKS `https://www.googleapis.com/oauth2/v3/certs`, issuer `https://accounts.google.com` (also accept `accounts.google.com`). Scopes `openid email profile`. `emailVerified` = claim `email_verified === true`.
- **Microsoft**: OIDC, multi-tenant ("common" endpoint, `https://login.microsoftonline.com/common/oauth2/v2.0/...`). Issuer is `https://login.microsoftonline.com/{tid}/v2.0` where `{tid}` is the token's own `tid` claim: `isValidIssuer` must check exactly that (and that `tid` is a GUID), never a wildcard. Scopes `openid email profile`. `subject` = `sub` (per-app) , `emailVerified` MUST be `false` (Entra's `email` is not a verified claim); use `email`, falling back to `preferred_username` only if it contains `@`.
- **GitLab**: OIDC at `https://gitlab.com` (authorize `/oauth/authorize`, token `/oauth/token`, JWKS `/oauth/discovery/keys`, issuer `https://gitlab.com`). Scopes `openid email profile`. `emailVerified` from the `email_verified` claim only if the docs say it is present, otherwise false.
- **Discord**: plain OAuth2 (not OIDC). Authorize `https://discord.com/oauth2/authorize`, token `https://discord.com/api/oauth2/token`, userinfo `https://discord.com/api/users/@me`. Scope `identify email`. `subject` = `id`, `emailVerified` = `verified === true`, `displayName` = `global_name ?? username`.

Rules: no `process.env`, no network, no DB, no logging, no extra scopes. `toProfile` is pure and must return `null` when there is no stable subject. Make sure `npx tsc --noEmit` and `npx eslint src/server/oauth` are clean (the `ProviderAdapter` type already checks the shape).

## Part 2: flip the UI (you own `src/components/**`, `src/app/**` UI pages, `src/lib/providers.ts`)

Use `providerStartUrl(id, { mode, returnTo })` from `@/lib/auth-client` (see the contract comments around "providers (sign in / link)") in `LoginForm.tsx` `handleProviderClick` for the four live providers (google, microsoft, gitlab, discord). The other 15 stay layout-only and must show a clear "Not available yet" state (no fake sign-in, no demo login).

1. Full-page redirect to `GET /api/auth/oauth/{provider}/start?mode=personal|business&returnTo=/dashboard`. Pass the current mode (Personal/Business).
2. Handle the return query on `/`: `?error=access_denied|state_invalid|provider_error|link_required|not_configured&provider=<id>` -> neutral, actionable message (for `link_required`: "An account with this email already exists. Sign in with your usual method, then link this provider under Connected accounts."). Read once with `useRef`, then `history.replaceState`.
3. Handle `?verify=1&enrollment=<id>&masked=...&mode=...` for a provider sign-up: open the Email verification dialog; after the code is verified do NOT ask for a password; call `signupCompleteProvider({ enrollmentId, proof, remember, displayName })` (contract: `SignupCompleteProviderRequest`), then go to `/dashboard`.
4. Account page "Connected accounts": Link calls `POST /api/auth/oauth/{provider}/link` then `window.location.assign(url)`; Unlink calls `POST /api/auth/identities/unlink` with a re-authentication prompt (`recent_auth_required` -> ReauthModal), and blocks removing the last sign-in method with a clear message.
5. Remove the old browser-only demo path from the LoginForm (`signInWithProvider` from `@/lib/client-auth`). Do NOT delete `src/lib/client-auth/**` or `src/app/auth/**` (Claude removes them after the engine is live).
6. Until the engine is LIVE (see the status table in `HANDOFF_AUTH.md`, row "OAuth sign-in"), build against the contract, and test only that the redirect URL is built correctly. Do not fake a signed-in state.

When the table says OAuth is LIVE, verify in the browser with Chrome DevTools once (mock-free): click each of the 4 buttons and confirm the browser lands on the provider's real consent page (do not enter anyone's credentials), cancel on the provider, confirm the `?error=access_denied` message shows. Report the results under **Requests** in `HANDOFF_AUTH.md` with the exact viewport sizes tested (390x844 and 1440x900).

Report in `HANDOFF_AUTH.md` under Requests when each part is done. Do not edit any file outside the folders listed above.
