# WebMasterStudio: provider setup guide (all 19 sign-in providers)

Step-by-step for creating the OAuth app at every provider, the exact **redirect (callback) URL** to enter, the scopes to ask for, and which values to put in `.env.local`.

Provider consoles change their screens often. The steps below name the pages and buttons as of this writing; if a label moved, look for the closest match. Items marked **(verify)** are the ones I could not confirm in the provider's own current documentation.

---

## 0. Rules that apply to every provider

1. **One callback URL pattern.** Our server finishes every sign-in at:

   ```
   {APP_URL}/api/auth/oauth/{provider}/callback
   ```

   The routes for these URLs are built in the next backend phase. You can register the URLs now.
2. **Secrets never go in chat, in code or in git.** Put them only in `.env.local` (git-ignored), then restart `npm run dev`. If a secret was ever pasted somewhere public, rotate it.
3. **Minimum permissions.** Ask only for identity (an ID, a name, an email if the provider gives one). Never ask for files, repos, messages or posting rights. An email from a provider is a *suggestion*, never proof; WebMasterStudio verifies a contact address itself with a code.
4. **Separate test and production apps** (brief FED-01). Create one app per environment, with different credentials and different redirect URLs. Write the owner, the scopes and the secret expiry date in the release register (section 21).
5. **Exact match.** Every provider compares the redirect URL character by character: protocol (`http`/`https`), host, port, path, and trailing slash. Copy it from this guide, do not retype it.
6. **Redirect URL is not the same as "origin" or "domain".** For our server flow the *redirect/callback* URL is what matters. Where a console also asks for "authorized origins" or "domains", enter the host only (no path).

### 0.1 Where the app runs (`APP_URL`)

| Situation | `APP_URL` | Notes |
|---|---|---|
| Normal local development | `http://localhost:3000` | Works for most providers. |
| **X** and **Spotify** local testing | `http://127.0.0.1:3000` | They reject `localhost`. Open the whole app at `http://127.0.0.1:3000` while testing these (the sign-in cookie belongs to one host name, so start and finish must use the same one). |
| **Apple** (and any provider that insists on HTTPS) | an `https://` domain | Apple does not accept `localhost` or plain `http`. Use a tunnel (0.2) or a real domain. |
| Production | `https://YOUR-DOMAIN` | Always https. |

### 0.2 Getting an https address on your own computer

Use a tunnel; it forwards a public https address to `localhost:3000`:

```
# Cloudflare quick tunnel (no account needed for a temporary address)
cloudflared tunnel --url http://localhost:3000
# prints something like https://random-words.trycloudflare.com
```

Then set `APP_URL=https://random-words.trycloudflare.com` in `.env.local` and use that host in the provider's redirect URL. A quick tunnel gets a **new address every time**, so for Apple use a named tunnel or a real subdomain you control (for example `login-dev.deftronic.org`).

### 0.3 The callback URL for each provider

| # | Provider (`id`) | Local callback URL | Production callback URL |
|---|---|---|---|
| 1 | Google (`google`) | `http://localhost:3000/api/auth/oauth/google/callback` | `https://YOUR-DOMAIN/api/auth/oauth/google/callback` |
| 2 | Microsoft (`microsoft`) | `http://localhost:3000/api/auth/oauth/microsoft/callback` | `https://YOUR-DOMAIN/api/auth/oauth/microsoft/callback` |
| 3 | Apple (`apple`) | **https only**, e.g. `https://login-dev.deftronic.org/api/auth/oauth/apple/callback` | `https://YOUR-DOMAIN/api/auth/oauth/apple/callback` |
| 4 | X (`x`) | `http://127.0.0.1:3000/api/auth/oauth/x/callback` | `https://YOUR-DOMAIN/api/auth/oauth/x/callback` |
| 5 | LinkedIn (`linkedin`) | `http://localhost:3000/api/auth/oauth/linkedin/callback` | `https://YOUR-DOMAIN/api/auth/oauth/linkedin/callback` |
| 6 | GitHub (`github`) | `http://localhost:3000/api/auth/oauth/github/callback` | `https://YOUR-DOMAIN/api/auth/oauth/github/callback` |
| 7 | Discord (`discord`) | `http://localhost:3000/api/auth/oauth/discord/callback` | `https://YOUR-DOMAIN/api/auth/oauth/discord/callback` |
| 8 | Facebook (`facebook`) | `http://localhost:3000/api/auth/oauth/facebook/callback` | `https://YOUR-DOMAIN/api/auth/oauth/facebook/callback` |
| 9 | Slack (`slack`) | `http://localhost:3000/api/auth/oauth/slack/callback` **(verify)**, or the https tunnel | `https://YOUR-DOMAIN/api/auth/oauth/slack/callback` |
| 10 | Zoom (`zoom`) | `http://localhost:3000/api/auth/oauth/zoom/callback` | `https://YOUR-DOMAIN/api/auth/oauth/zoom/callback` |
| 11 | Figma (`figma`) | `http://localhost:3000/api/auth/oauth/figma/callback` | `https://YOUR-DOMAIN/api/auth/oauth/figma/callback` |
| 12 | Notion (`notion`) | `http://localhost:3000/api/auth/oauth/notion/callback` (use `localhost`, **not** `127.0.0.1`) | `https://YOUR-DOMAIN/api/auth/oauth/notion/callback` |
| 13 | GitLab (`gitlab`) | `http://localhost:3000/api/auth/oauth/gitlab/callback` | `https://YOUR-DOMAIN/api/auth/oauth/gitlab/callback` |
| 14 | Bitbucket (`bitbucket`) | `http://localhost:3000/api/auth/oauth/bitbucket/callback` **(verify)** | `https://YOUR-DOMAIN/api/auth/oauth/bitbucket/callback` |
| 15 | Spotify (`spotify`) | `http://127.0.0.1:3000/api/auth/oauth/spotify/callback` (**not** `localhost`) | `https://YOUR-DOMAIN/api/auth/oauth/spotify/callback` |
| 16 | Twitch (`twitch`) | `http://localhost:3000/api/auth/oauth/twitch/callback` | `https://YOUR-DOMAIN/api/auth/oauth/twitch/callback` |
| 17 | Kakao (`kakao`) | `http://localhost:3000/api/auth/oauth/kakao/callback` | `https://YOUR-DOMAIN/api/auth/oauth/kakao/callback` |
| 18 | Amazon (`amazon`) | `http://localhost:3000/api/auth/oauth/amazon/callback` **(verify)** | `https://YOUR-DOMAIN/api/auth/oauth/amazon/callback` |
| 19 | LINE (`line`) | `http://localhost:3000/api/auth/oauth/line/callback` | `https://YOUR-DOMAIN/api/auth/oauth/line/callback` |

Account **linking** (Connected accounts) uses the same callback URL, so you register nothing extra.

### 0.4 Environment variables

Every provider uses `OAUTH_<NAME>_CLIENT_ID` and `OAUTH_<NAME>_CLIENT_SECRET`, plus a few extras where listed. Add them to `.env.local`:

```
APP_URL=http://localhost:3000

OAUTH_GOOGLE_CLIENT_ID=
OAUTH_GOOGLE_CLIENT_SECRET=

OAUTH_MICROSOFT_CLIENT_ID=
OAUTH_MICROSOFT_CLIENT_SECRET=
OAUTH_MICROSOFT_TENANT=common

OAUTH_APPLE_CLIENT_ID=        # the Services ID, e.g. org.deftronic.webmasterstudio.web
OAUTH_APPLE_TEAM_ID=
OAUTH_APPLE_KEY_ID=
OAUTH_APPLE_PRIVATE_KEY=      # contents of the .p8 file, newlines written as \n

OAUTH_X_CLIENT_ID=
OAUTH_X_CLIENT_SECRET=

OAUTH_LINKEDIN_CLIENT_ID=
OAUTH_LINKEDIN_CLIENT_SECRET=

OAUTH_GITHUB_CLIENT_ID=
OAUTH_GITHUB_CLIENT_SECRET=

OAUTH_DISCORD_CLIENT_ID=
OAUTH_DISCORD_CLIENT_SECRET=

OAUTH_FACEBOOK_CLIENT_ID=     # the App ID
OAUTH_FACEBOOK_CLIENT_SECRET= # the App Secret

OAUTH_SLACK_CLIENT_ID=
OAUTH_SLACK_CLIENT_SECRET=

OAUTH_ZOOM_CLIENT_ID=
OAUTH_ZOOM_CLIENT_SECRET=

OAUTH_FIGMA_CLIENT_ID=
OAUTH_FIGMA_CLIENT_SECRET=

OAUTH_NOTION_CLIENT_ID=
OAUTH_NOTION_CLIENT_SECRET=

OAUTH_GITLAB_CLIENT_ID=
OAUTH_GITLAB_CLIENT_SECRET=
# OAUTH_GITLAB_ISSUER=https://gitlab.com   # only for a self-managed GitLab (register it explicitly)

OAUTH_BITBUCKET_CLIENT_ID=    # the consumer Key
OAUTH_BITBUCKET_CLIENT_SECRET=

OAUTH_SPOTIFY_CLIENT_ID=
OAUTH_SPOTIFY_CLIENT_SECRET=

OAUTH_TWITCH_CLIENT_ID=
OAUTH_TWITCH_CLIENT_SECRET=

OAUTH_KAKAO_CLIENT_ID=        # the REST API key
OAUTH_KAKAO_CLIENT_SECRET=

OAUTH_AMAZON_CLIENT_ID=
OAUTH_AMAZON_CLIENT_SECRET=

OAUTH_LINE_CLIENT_ID=         # the Channel ID
OAUTH_LINE_CLIENT_SECRET=     # the Channel secret
```

A provider is switched on only when its client ID and secret are set **and** its feature flag is on. A provider with missing values stays hidden.

### 0.5 Easiest order to do them

Do the easy ones first so the whole flow can be tested early:
**Google, Microsoft, GitLab, Discord, GitHub, LinkedIn, Twitch, Bitbucket, Slack, Facebook, Zoom, Figma, Notion, Kakao, LINE, Amazon, Spotify, X, Apple.**
Apple needs a paid developer account and https; X needs developer access and sometimes a paid tier; Spotify and Facebook need approval before the public can use them.

---

## 1. Google (IDP-01)

1. Open <https://console.cloud.google.com> and pick or create a project.
2. **APIs & Services -> OAuth consent screen** (Google may call it *Google Auth Platform*): User type **External**; app name, support email, developer email; scopes `openid`, `email`, `profile` (all non-sensitive). While the app is in **Testing**, add the Gmail and Workspace accounts you will test with under **Test users**. To let anyone sign in, click **Publish app**.
3. **APIs & Services -> Credentials -> Create credentials -> OAuth client ID -> Application type: Web application**.
4. **Authorized redirect URIs -> Add URI:** the Google callback from 0.3 (local, and later production).
5. Copy the **Client ID** and **Client secret** into `OAUTH_GOOGLE_CLIENT_ID` / `OAUTH_GOOGLE_CLIENT_SECRET`.
6. If an earlier secret was pasted in chat: open the client and **add a new secret, then disable/delete the old one**.

Scopes we request: `openid email profile`. We validate the ID token (signature, issuer `https://accounts.google.com`, audience, expiry, nonce) and key the person by `sub`. The `hd` claim is used only as Google Workspace context. **Test:** a personal Gmail and a Google Workspace account.

## 2. Microsoft (IDP-02)

1. Open <https://entra.microsoft.com> -> **Identity -> Applications -> App registrations -> New registration**.
2. Name `WebMasterStudio`. **Supported account types:** "Accounts in any organizational directory and personal Microsoft accounts".
3. **Redirect URI:** platform **Web** (not SPA), value = the Microsoft callback from 0.3. Register.
   - Your existing app uses the **SPA** platform for the old demo. Either add a second **Web** redirect to the same registration (Authentication -> Add a platform -> Web) or create a new registration.
4. **Overview:** copy **Application (client) ID** -> `OAUTH_MICROSOFT_CLIENT_ID`.
5. **Certificates & secrets -> New client secret** -> copy the **Value** immediately -> `OAUTH_MICROSOFT_CLIENT_SECRET`. Note the expiry date (maximum 24 months) in the release register.
6. **API permissions:** `openid`, `profile`, `email` (delegated). No admin consent needed.
7. `OAUTH_MICROSOFT_TENANT=common` (personal + work accounts).

We validate the issuer **in its tenant context** (`https://login.microsoftonline.com/{tid}/v2.0`, using the token's `tid`) and key the person by the stable subject within that tenant. `preferred_username` and `email` are only hints. **Test:** an Outlook.com account, a work account and a guest from another tenant (the guest gets only the memberships assigned to them).

## 3. Apple (IDP-03)  - needs a paid Apple Developer account and https

1. Sign in at <https://developer.apple.com/account> -> **Certificates, Identifiers & Profiles**.
2. **Identifiers -> +  -> App IDs -> App:** create a primary App ID (for example `org.deftronic.webmasterstudio`) and enable the **Sign in with Apple** capability.
3. **Identifiers -> +  -> Services IDs:** create a Services ID (for example `org.deftronic.webmasterstudio.web`). **This is the client ID.** Enable **Sign in with Apple -> Configure:**
   - **Primary App ID:** the one from step 2.
   - **Domains and Subdomains:** your host only, e.g. `login-dev.deftronic.org` (no `https://`, no path, no port).
   - **Return URLs:** the Apple callback from 0.3. **It must be `https://`; Apple does not accept `localhost`.**
4. **Keys -> + :** create a key with **Sign in with Apple** enabled, linked to the primary App ID. **Download the `.p8` file (only once)** and note the **Key ID**. Your **Team ID** is shown under Membership.
5. Put the values in `.env.local`: `OAUTH_APPLE_CLIENT_ID` (Services ID), `OAUTH_APPLE_TEAM_ID`, `OAUTH_APPLE_KEY_ID`, `OAUTH_APPLE_PRIVATE_KEY` (the `.p8` text, newlines as `\n`). **There is no static client secret:** our server creates it as an ES256 JWT signed with the key (issuer = Team ID, subject = Services ID, audience `https://appleid.apple.com`) and renews it before it expires. Check Apple's "Creating a client secret" page for the current maximum lifetime **(verify)**; the commonly cited limit is 6 months.
6. **Private relay email (needed for MAIL-04):** in the Apple Developer account go to **Certificates, Identifiers & Profiles -> More -> Configure Sign in with Apple for Email Communication** and register the domain/address we send from (after SPF and DKIM pass). Without it, mail to `@privaterelay.appleid.com` addresses is dropped.

Notes: Apple answers with a **POST** (`form_post`), so the callback accepts POST. The person's name and email arrive **only the first time** they authorize, so the server stores them then. Test "Share My Email", "Hide My Email" and a repeat sign-in with no name. In Safari the cross-site POST callback needs special cookie handling (OPS-01); we handle it, but test it.

## 4. X (IDP-04)

1. Open <https://developer.x.com> -> **Developer Portal -> Projects & Apps**. Create a project and an app. (Access tier and pricing change; check what the portal offers. **verify**)
2. App -> **User authentication settings -> Set up:**
   - **App permissions:** Read.
   - **Type of App:** *Web App, Automated App or Bot* (a **confidential** client, so it gets a secret).
   - **Callback URI / Redirect URL:** the X callback from 0.3. For local use **`http://127.0.0.1:3000/...`** (X rejects `localhost`), exact match, **no query string**, up to 10 URLs per app. Production must be https.
   - **Website URL:** required (your site).
3. **Keys and tokens -> OAuth 2.0 Client ID and Client Secret -> Generate** -> `OAUTH_X_CLIENT_ID` / `OAUTH_X_CLIENT_SECRET`.
4. Flow: OAuth 2.0 authorization code **with PKCE (S256)**. Scopes: `users.read tweet.read` (needed to call `GET /2/users/me`) **(verify)**. Ask for email only if the app has the email permission (needs privacy-policy and terms URLs in the app settings) **(verify)**.
5. Key the person on the numeric `id` from `/2/users/me`. A renamed handle returns to the same account; a user with no email finishes setup with a local code.

Local test: run the whole app at `http://127.0.0.1:3000` (`APP_URL=http://127.0.0.1:3000`).

## 5. LinkedIn (IDP-05)

1. Open <https://www.linkedin.com/developers/apps> -> **Create app.** It needs a LinkedIn **Company Page**, a logo and a privacy policy URL.
2. **Products** tab -> request **Sign In with LinkedIn using OpenID Connect** (normally approved at once).
3. **Auth** tab -> **Authorized redirect URLs for your app:** the LinkedIn callback from 0.3. Copy the **Client ID** and **Primary Client Secret**.
4. Scopes: `openid profile email`. We validate the ID token and key the person by its `sub`. The email and `email_verified` are optional: a member who has neither confirms an address locally with a code. Job titles and profile data never affect company access.

## 6. GitHub (IDP-06)

1. Open <https://github.com/settings/developers> -> **OAuth Apps -> New OAuth App** (use an organization's settings page if the app should belong to the company).
2. **Homepage URL:** `http://localhost:3000` (production: your site). **Authorization callback URL:** the GitHub callback from 0.3. An OAuth App takes **one** callback URL, so make **one app for test and one for production**.
3. **Generate a new client secret.** Copy the **Client ID** and the secret.
4. Scopes: none for identity, plus `user:email` **only** if you want the email suggestion. **Never request `repo` or any repository access.**
5. We read `GET https://api.github.com/user` and key the person by the durable numeric `id`. If `user:email` was granted we read `GET /user/emails` and pick the **primary, verified** one as a suggestion. A private profile email and a renamed handle must both work.

## 7. Discord (IDP-07)

1. Open <https://discord.com/developers/applications> -> **New Application** (name `WebMasterStudio`).
2. **OAuth2 -> Redirects -> Add Redirect:** the Discord callback from 0.3. **Save Changes.**
3. Copy the **Client ID**; **Reset Secret** to get the **Client Secret** (shown once).
4. Scopes: `identify` (and `email` only if needed). We call `GET /users/@me` and keep the user ID as a **string** (it is larger than JavaScript's safe integer limit). Missing or unverified email -> local verification.

## 8. Facebook (IDP-08)

1. Open <https://developers.facebook.com> -> **My Apps -> Create App**. Choose the use case for authenticating with **Facebook Login**.
2. **Facebook Login -> Settings:** **Valid OAuth Redirect URIs:** the Facebook callback from 0.3. Keep **Strict Mode** on (exact match). In *Development mode* `http://localhost` is accepted; **a public app needs https** (current Meta rules, **verify**).
3. **App settings -> Basic:** copy **App ID** (-> `OAUTH_FACEBOOK_CLIENT_ID`) and **App Secret** (-> `OAUTH_FACEBOOK_CLIENT_SECRET`). Fill in **Privacy Policy URL**, **Terms**, an app icon, a category and the **data-deletion** URL or instructions (needed for OPS-04).
4. The app starts in **Development mode**: only people with a role on the app (admin/developer/tester) can sign in; add testers under **App roles**. For the public, switch the toggle at the top of the dashboard to **Live** once the policy URLs are complete and the app meets Meta's access requirements.
5. Permissions: `public_profile` and optionally `email`. We validate the token for our app, then read `GET /me?fields=id,name,email`. The **app-scoped ID** is the key. A person who shares only the public profile finishes with a local code.

## 9. Slack (IDP-09)

1. Open <https://api.slack.com/apps> -> **Create New App -> From scratch**. Pick a development workspace.
2. **OAuth & Permissions -> Redirect URLs -> Add New Redirect URL:** the Slack callback from 0.3 -> **Save URLs.** Slack documentation examples use `http://localhost`, but if it refuses, use the https tunnel **(verify)**.
3. **Basic Information:** copy **Client ID** and **Client Secret**.
4. Use the dedicated **Sign in with Slack (OpenID Connect)** flow: authorize at `https://slack.com/openid/connect/authorize` with scopes **`openid profile email`** only. **Do not add bot scopes**; sign-in and bot installation stay separate.
5. Validate the ID token, key the person by `sub`, and keep the workspace (team) id as separate context. A Slack sign-in must never grant access to an unrelated WebMasterStudio company. For people from other workspaces, check **Manage Distribution** on the app **(verify)**. **Test** with two workspaces.

## 10. Zoom (IDP-10)

1. Open <https://marketplace.zoom.us> -> **Develop -> Build App -> General App**, and choose **User-managed**.
2. **App credentials:** copy **Client ID** and **Client Secret**. **OAuth Redirect URL:** the Zoom callback from 0.3. **OAuth allow list:** add the **same URL** (the allow list is compared exactly in strict mode).
3. **Scopes:** add `user:read:user` (the user's own basic profile). Add nothing else.
4. **Basic Information:** app name, description, company name and developer contact are required before authorization works.
5. We call `GET https://api.zoom.us/v2/users/me` and store the Zoom user ID. An ordinary user must be able to sign in without account-wide admin permissions. If their Zoom admin restricts app approval, show the way back to email sign-in.
6. Until the app is published/approved, only users of your own Zoom account can authorize it.

## 11. Figma (IDP-11)

1. Open <https://www.figma.com/developers/apps> -> **Create a new app.** Fill name, logo and website.
2. In the app page: **Callback URLs:** add the Figma callback from 0.3. **Generate a client secret.** Copy **Client ID** and secret.
3. Scope: **`current_user:read`** only (the consent screen should ask for nothing about files).
4. Endpoints: authorize at `https://www.figma.com/oauth`, token at `https://api.figma.com/v1/oauth/token` **(verify, an older path exists)**, identity from `GET https://api.figma.com/v1/me` (use its `id`).
5. To let external (non-team) users sign in, the app must be **published**; confirm Figma's current publishing requirements before the public button goes live.

## 12. Notion (IDP-12)  - confirm it suits sign-in before enabling

1. Open <https://www.notion.so/profile/integrations> -> **New integration.** Set **Type: Public.**
2. Fill the required info: name, logo, company name, website, **privacy policy URL**, **terms URL**, support email.
3. **OAuth Domain & URIs -> Redirect URIs:** the Notion callback from 0.3. Use **`localhost`, not `127.0.0.1`** for local testing (community-documented, **verify**).
4. **Capabilities:** the minimum, including reading user information with email addresses.
5. **Secrets:** copy the **OAuth client ID** and **OAuth client secret**.
6. Authorization uses `owner=user`. Trust the response only when `owner.type == "user"` and `owner.user.type == "person"`; use `owner.user.id` as the identifier. **A bot or workspace ID must never create a person session.**
7. Notion's standard consent includes **choosing pages to share**. The brief says: if that is required merely to sign in, keep this button behind its feature flag (off) and offer email instead. Decide after trying the consent screen.

## 13. GitLab (IDP-13)

1. Open <https://gitlab.com/-/user_settings/applications> (or a group's *Settings -> Applications*) -> **Add new application.**
2. **Name** `WebMasterStudio`. **Redirect URI:** the GitLab callback from 0.3.
3. **Confidential: checked** (this server flow uses a secret). *Your earlier demo app was non-confidential for the browser-only flow; create a new one or edit it.*
4. **Scopes:** `openid`, `profile`, `email`. Save, then copy the **Application ID** and **Secret**.
5. We use OpenID Connect: validate the ID token and key the person by **issuer + subject** (issuer `https://gitlab.com`). Equal subject strings from different issuers never resolve to one person. A private email -> finish with a local code. A self-managed GitLab is a **separate issuer** you register explicitly with `OAUTH_GITLAB_ISSUER`.

## 14. Bitbucket (IDP-14)

1. Open <https://bitbucket.org>, choose your **Workspace -> Workspace settings -> OAuth consumers -> Add consumer.**
2. **Name** `WebMasterStudio`. **Callback URL:** the Bitbucket callback from 0.3 **(verify that http://localhost is accepted; otherwise use the https tunnel)**. Leave **"This is a private consumer"** unchecked.
3. **Permissions:** **Account: Read**, and **Account: Email** if you want the email suggestion.
4. Save, then expand the consumer to copy **Key** (-> `OAUTH_BITBUCKET_CLIENT_ID`) and **Secret**.
5. We read `GET https://api.bitbucket.org/2.0/user` and key the person by the **`uuid`**. With the email permission we read the email list and distinguish **confirmed** from **unconfirmed**; an unconfirmed address cannot become a recovery address until our local check passes.

## 15. Spotify (IDP-15)

1. Open <https://developer.spotify.com/dashboard> -> **Create app.** Choose the **Web API**.
2. **Redirect URIs:** the Spotify callback from 0.3. **Spotify rejects `localhost`.** Use **`http://127.0.0.1:3000/api/auth/oauth/spotify/callback`** (loopback IP literal) for local work, `https` for production. If the dashboard rewrites `127.0.0.1` to `localhost` after saving (some developers report this), edit it back.
3. **Settings:** copy the **Client ID** and **View client secret**.
4. Scopes: none for identity; `user-read-email` only if you want an email (always treat it as **unverified**). We read `GET /v1/me` and use the stable account id it returns (the brief names `account_id`; use the stable id field in the response).
5. **Access limits:** a new app is in **Development mode**: only users you list under **Settings -> User Management** can sign in. Moving to wider access needs Spotify's extended-quota approval (the brief notes it requires a launched service and at least 250,000 monthly active users). Keep the button limited to testers (feature flag) until approved.

## 16. Twitch (IDP-16)

1. Sign in at <https://dev.twitch.tv/console> and **turn on two-factor authentication** on the Twitch account (required to register an app).
2. **Applications -> Register Your Application:** **Name**; **OAuth Redirect URLs:** the Twitch callback from 0.3 (`http://localhost` is accepted); **Category:** Website Integration; **Client Type: Confidential.**
3. **Manage -> New Secret.** Copy **Client ID** and the secret.
4. OpenID Connect code flow: scope `openid` (add `user:read:email` only if you need email). Ask for the claims `email`, `email_verified`, `preferred_username` through the `claims` parameter if wanted **(verify the exact format in Twitch's OIDC page)**. Validate the ID token (issuer `https://id.twitch.tv/oauth2`) and key the person by `sub`. A changed display name still returns to the same account.

## 17. Kakao (IDP-17)

1. Open <https://developers.kakao.com> -> **My Application -> Add an application.**
2. **App -> Platform key -> REST API key:** copy it (**this is the `client_id`**) and register the **Redirect URI:** the Kakao callback from 0.3. It must match exactly.
3. **Product settings -> Kakao Login:** switch **Activation** on. Under **OpenID Connect**, switch it **on** (it works only when Kakao Login is on).
4. **Consent items:** nickname and profile image are enough. Add the account email only if the app's permissions and the user's consent allow it.
5. **Security -> Client secret:** generate and **activate** a secret (it is on by default; token requests then require it). Keep it server-side only.
6. Authorization: scope `openid` (so an ID token is issued) and always send a `nonce`. Key the person by the app-scoped subject. If the user has no available email, they verify an address with a local code after the KakaoTalk app returns them to the browser.

## 18. Amazon (IDP-18)

1. Open <https://developer.amazon.com/loginwithamazon/console/site/lwa/overview.html> (Login with Amazon) -> **Create a New Security Profile.** Fill name, description and a **Consent Privacy Notice URL**.
2. Click the gear next to the profile -> **Web Settings -> Edit:**
   - **Allowed Origins:** `http://localhost:3000` (host only; optional for the code flow).
   - **Allowed Return URLs:** the Amazon callback from 0.3 **(verify http://localhost is accepted; production must be https)**.
3. Copy **Client ID** and **Client Secret**.
4. Scope: **`profile:user_id`** (identity only; the consent screen must not ask for postal or shopping data) **(verify the scope name)**. We map the returned `user_id` and collect a contact inbox locally with a code.

## 19. LINE (IDP-19)

1. Open <https://developers.line.biz/console/> -> create or choose a **Provider** -> **Create a LINE Login channel** (App type: **Web app**).
2. **LINE Login tab -> Callback URL:** the LINE callback from 0.3 (you can add several, one per line; `http://localhost` works for testing).
3. **Basic settings:** copy the **Channel ID** (-> `OAUTH_LINE_CLIENT_ID`) and **Channel secret** (-> `OAUTH_LINE_CLIENT_SECRET`).
4. **OpenID Connect -> Email address permission -> Apply** (needs a privacy-policy URL and a screenshot). Until LINE approves it, expect no email.
5. Switch the channel from **Developing** to **Published** so ordinary users can sign in.
6. Scope: `openid` (and `profile`; `email` only after approval). We validate the ID token for **this channel** (issuer `https://access.line.me`, audience = Channel ID) and key the person by `sub`. Test: openid only, with a local email code, and returning from the LINE app to the mobile browser.

---

## 20. Test every provider (brief QA-02)

For each provider that you switch on, run and record: new sign-up, repeat sign-in, explicit linking, the person pressing "Cancel" / denying consent, a callback failure or replay, a sign-in with no email, and a business enrollment with a separate work address. Where the provider supports it, test deauthorization. If a provider only works for testers, record the restriction and **keep its public flag off**.

## 21. Provider release register (FED-01 template)

Keep one row per provider (put it in your tracker; the server keeps the same fields in its `provider_registry` table).

| Provider | Owner | Environment | App ID | Scopes | Callback URL(s) | Approval status | Secret expires | Last test date | Public flag |
|---|---|---|---|---|---|---|---|---|---|
| Google | | test / prod | | openid email profile | | | | | off |
| Microsoft | | | | | | | | | off |
| (one row for each of the 19) | | | | | | | | | off |

## 22. Before going to production

- New **production** app (or production credentials) for every enabled provider; **https** callback URLs only.
- Secrets in a secret manager, not in files on a server; note every expiry date and rotate before it.
- Publish or submit for review where the provider requires it (Google consent screen, Facebook Live mode, LINE publish, Figma publish, Zoom, Spotify extended quota, Notion, LinkedIn).
- Add a **support email, privacy policy and terms page** (several providers require URLs) and a **data-deletion** path (OPS-04).
- Turn each provider on **one at a time** with an owner, a monitoring signal and a tested switch to turn it off.

## What to tell me when a provider is done

Only: "Google is done" (or the provider name) and that you filled the two `OAUTH_<NAME>_*` values in `.env.local`. **Do not paste the secret.** I will restart the server, switch the provider on for testing and test the flow.
