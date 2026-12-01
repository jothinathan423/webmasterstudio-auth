# Frontend-only sign-in (demo)

No custom backend and no database. Google and Microsoft sign in directly from the browser. Discord uses the browser-only implicit grant. GitLab uses the authorization code flow with PKCE (no secret). GitHub is not offered because it cannot be done securely without a server (see "Limits").

Code: `src/lib/client-auth/` (one file per provider + `index.ts`, the common service), `src/app/auth/redirect` (Microsoft popup), `src/app/auth/callback` (Discord), `src/app/auth/gitlab` (GitLab).

## 1. Environment variables

Put these in `.env.local` (this file is git-ignored). They are public client IDs, not secrets. **Restart `npm run dev` after editing.**

```
NEXT_PUBLIC_GOOGLE_CLIENT_ID=
NEXT_PUBLIC_MICROSOFT_CLIENT_ID=
NEXT_PUBLIC_MICROSOFT_TENANT_ID=common
NEXT_PUBLIC_DISCORD_CLIENT_ID=
NEXT_PUBLIC_GITLAB_CLIENT_ID=
# only for a self-managed GitLab (default is https://gitlab.com):
# NEXT_PUBLIC_GITLAB_URL=
```

Never put a client secret in any `NEXT_PUBLIC_` variable.

## 2. Flows

| Provider | Library / flow | What the browser holds |
|---|---|---|
| Google | Google Identity Services, token model, popup. The access token is used once to call Google's `userinfo` endpoint, so Google itself validates it. | Token in memory only. Profile (name, email, picture, id) in browser storage. |
| Microsoft | MSAL.js, authorization code + PKCE, popup. Profile from Microsoft Graph (`/me`, photo). | Tokens in MSAL's own sessionStorage cache (restores the session after a refresh). Profile in browser storage. |
| Discord | OAuth implicit grant (redirect). Token arrives in the URL fragment, is used once, then discarded. `state` is checked. | Profile only. |
| GitLab | Authorization code + PKCE (redirect). The code is swapped for a token with a one-time verifier, no secret. The token is used once for the OIDC `userinfo` call, then dropped. `state` is checked. | Profile only. |

Sessions are valid as long as the provider's token (about 1 hour for Google/Microsoft, longer for Discord). Microsoft renews silently through MSAL; the others ask the person to sign in again. "Remember me" keeps the profile in localStorage, otherwise it lasts for the tab.

## 3. Provider consoles

### Google
1. https://console.cloud.google.com -> create a project -> **APIs & Services -> OAuth consent screen** (External, add yourself as a test user).
2. **Credentials -> Create credentials -> OAuth client ID -> Web application**.
3. **Authorized JavaScript origins:** `http://localhost:3000` (and your real domain later). No redirect URI is needed for this flow.
4. Copy the Client ID into `NEXT_PUBLIC_GOOGLE_CLIENT_ID`.

### Microsoft
1. https://entra.microsoft.com -> **App registrations -> New registration**.
2. Supported account types: "Accounts in any organizational directory and personal Microsoft accounts" (then tenant = `common`), or single tenant (then set `NEXT_PUBLIC_MICROSOFT_TENANT_ID` to your tenant ID).
3. **Redirect URI:** platform **Single-page application (SPA)**, value `http://localhost:3000/auth/redirect`.
4. Copy **Application (client) ID** into `NEXT_PUBLIC_MICROSOFT_CLIENT_ID`. API permission `User.Read` (delegated) is added by default.

### Discord
1. https://discord.com/developers/applications -> New Application -> **OAuth2**.
2. **Redirects:** `http://localhost:3000/auth/callback`
3. Copy the **Client ID** into `NEXT_PUBLIC_DISCORD_CLIENT_ID`. (Ignore the client secret; it is not used.)

### GitLab
1. https://gitlab.com/-/user_settings/applications -> **Add new application**.
2. **Name:** `WebMasterStudio Demo`. **Redirect URI:** `http://localhost:3000/auth/gitlab`.
3. **Uncheck "Confidential"** (this makes it a public client, which is what PKCE is for).
4. Scopes: tick `openid`, `profile`, `email`. Save.
5. Copy the **Application ID** into `NEXT_PUBLIC_GITLAB_CLIENT_ID`. (Ignore the secret; it is not used.)

For production add your real https origin and redirect URLs in each console.

## 4. Test

1. Fill the IDs, restart the dev server, open http://localhost:3000.
2. Click each provider. A missing ID shows "not set up yet". After sign-in you land on `/dashboard` with the real name, email, picture, provider and provider user ID.
3. Refresh the dashboard: you stay signed in. Sign out clears the profile and, for Microsoft, MSAL's cache.
4. Demo account without any provider: `alex@deftronic.org` / `Demo@12345` (local sample data only).

## 5. Limits (read this)

- **GitHub (not offered)** needs the OAuth app's client secret to exchange the code for a token, and GitHub's token endpoint blocks browser requests. Secrets must never be in frontend code. To support it you need a small trusted server or an auth service that holds the secret (Firebase Authentication, Supabase Auth, Auth0, or a Next.js route handler).
- **Display only.** A browser cannot prove who someone is to a server. The stored profile can be edited by the user in dev tools. Use this for showing a profile, never to protect private data or to authorize actions.
- Discord's implicit grant is the least strict OAuth flow; use the code flow with a server in production.
- The email/password form is a local demo against `src/data/users.json` (plain-text passwords). It is not real authentication.
- The earlier server-side Auth.js version is saved in `git stash` ("authjs-backend"). Restore it with `git stash pop` if you want a server-backed version again.
