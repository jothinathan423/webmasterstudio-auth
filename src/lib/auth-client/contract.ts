/**
 * THE API CONTRACT between the UI (Antigravity) and the server (Claude).
 * Owned by Claude. The UI imports these types through "@/lib/auth-client".
 * If the UI needs a change, it asks in HANDOFF.md ("Requests for Claude").
 *
 * Rules for every endpoint
 *  - JSON in, JSON out. Always send "Content-Type: application/json".
 *  - Success: { ok: true, ... }.  Failure: { ok: false, code, ... } (HTTP 4xx/5xx).
 *  - A signed-in browser must add the header "x-csrf-token" (value from GET /api/auth/session)
 *    on state-changing calls marked [csrf]. The client helper does this for you.
 *  - Public email endpoints are "neutral": they never reveal whether an address already has an
 *    account (same shape and wording either way).
 */

export type EmailMode = "personal" | "business";

/* ----------------------------- shared shapes ----------------------------- */

export type UserEmail = {
  id: string;
  /** exactly as the person entered it */
  address: string;
  purpose: "personal" | "work";
  /** epoch ms, null = not verified */
  verifiedAt: number | null;
  isLogin: boolean;
  isRecovery: boolean;
};

export type LinkedIdentity = {
  id: string;
  /** "google" | "microsoft" | ... (provider id) */
  provider: string;
  linkedAt: number;
  displayHint: string | null;
};

export type Membership = {
  orgId: string;
  orgName: string;
  role: "admin" | "member";
  status: "pending" | "active" | "suspended" | "removed";
};

export type SessionUser = {
  id: string;
  displayName: string | null;
  emails: UserEmail[];
  identities: LinkedIdentity[];
  hasPassword: boolean;
  memberships: Membership[];
};

export type SessionInfo =
  | { authenticated: false }
  | {
      authenticated: true;
      /** send as header x-csrf-token on [csrf] calls */
      csrf: string;
      user: SessionUser;
      session: { method: string; remember: boolean; authTime: number; fresh: boolean };
    };

/* ----------------------------- error codes ----------------------------- */

export type ErrorCode =
  | "bad_request"
  | "forbidden"
  | "rate_limited" // + retryAfterSeconds
  | "invalid_credentials" // sign-in: neutral, never says which part was wrong
  | "incorrect" // wrong code
  | "expired" // code too old
  | "superseded" // a newer code was sent
  | "locked" // too many wrong attempts for this code
  | "too_soon" // resend before the delay ended (+ retryAfterSeconds)
  | "consumer_domain" // business mode with a free mailbox / Apple relay
  | "company_domain" // personal mode with an address on a registered company's domain: use Business email
  | "already_exists" // the operator tried to create a company that already exists
  | "weak_password" // + reason + message
  | "invalid_token" // reset / invitation token invalid, used or expired
  | "proof_expired" // took too long to choose a password after verifying the mailbox
  | "recent_auth_required" // sensitive action: sign in again first
  | "not_found"
  | "unavailable";

export type Failure = { ok: false; code: ErrorCode; retryAfterSeconds?: number; message?: string };

export type PasswordProblem = "too_short" | "too_long" | "common" | "compromised";
export type WeakPassword = { ok: false; code: "weak_password"; reason: PasswordProblem; message: string };

/* ----------------------------- email verification ----------------------------- */

/** POST /api/auth/email/start  (also used for the "Email verification" button) */
export type EmailStartRequest = { email: string; mode: EmailMode };
export type EmailStartResponse =
  | {
      ok: true;
      /** keep it; every later call of this journey needs it */
      enrollmentId: string;
      /** e.g. "a•••@d•••.org" - show it, never the full address back from the server */
      maskedEmail: string;
      resendAfterSeconds: number;
      /** always "code" for now */
      next: "code";
    }
  | Failure;

/** POST /api/auth/email/verify */
export type EmailVerifyRequest = { enrollmentId: string; code: string };
export type EmailVerifyResponse =
  | {
      ok: true;
      /** one-time proof needed by /api/auth/signup/complete (valid ~15 min) */
      proof: string;
      /** business mode: label to show */
      verifiedAs: "email" | "work_email";
      /** business mode only: what happens with company access (see CompanyState) */
      company?: CompanyState;
    }
  | (Failure & { attemptsLeft?: number });

/**
 * Business mode result after the work mailbox is verified. Show exactly these labels:
 *  active                    -> "Business access active" (+ role)
 *  awaiting_approval         -> "Work email verified" + "Awaiting company approval"
 *  domain_not_registered     -> "Work email verified" + "Company domain not set up yet" (show domain setup / contact admin)
 *  no_match                  -> "No company matches this address" (similar spelling / unapproved subdomain)
 */
export type CompanyState =
  | { state: "active"; orgName: string; role: "admin" | "member" }
  | { state: "awaiting_approval"; orgName: string }
  | { state: "domain_not_registered"; domain: string }
  | { state: "no_match"; domain: string };

/** POST /api/auth/email/resend */
export type EmailResendRequest = { enrollmentId: string };
export type EmailResendResponse = { ok: true; resendAfterSeconds: number } | Failure;

/** POST /api/auth/email/change  (typo fix: same journey, new address, old code is invalidated) */
export type EmailChangeRequest = { enrollmentId: string; email: string };
export type EmailChangeResponse = EmailStartResponse;

/* ----------------------------- sign-up, sign-in, sign-out ----------------------------- */

/** POST /api/auth/signup/complete   (sets the session cookie) */
export type SignupCompleteRequest = {
  enrollmentId: string;
  proof: string;
  password: string;
  remember: boolean;
  displayName?: string;
};
export type SignupCompleteResponse = { ok: true } | WeakPassword | Failure;

/** POST /api/auth/signin   (sets the session cookie) */
export type SignInRequest = { email: string; password: string; remember: boolean; mode?: EmailMode };
export type SignInResponse = { ok: true } | Failure;

/** POST /api/auth/signout  [csrf] */
export type SignOutResponse = { ok: true };

/* ----------------------------- password recovery ----------------------------- */

/** POST /api/auth/recovery/request  - always { ok: true } (same for known and unknown addresses) */
export type RecoveryRequest = { email: string };
export type RecoveryRequestResponse = { ok: true } | Failure;

/** POST /api/auth/recovery/reset   (does NOT sign the person in; they sign in normally afterwards) */
export type RecoveryResetRequest = { token: string; password: string };
export type RecoveryResetResponse = { ok: true } | WeakPassword | Failure;

/* ----------------------------- providers (sign in / link) ----------------------------- */

export type ProviderInfo = {
  id: string;
  name: string;
  /** shown in the large top block */
  featured: boolean;
  /** only providers enabled for this environment are returned (feature flags) */
  enabled: true;
};
/** GET /api/auth/providers */
export type ProvidersResponse = { ok: true; providers: ProviderInfo[] };

/**
 * Sign in / sign up with a provider = a FULL-PAGE redirect:
 *   window.location.assign(providerStartUrl(id, { mode, returnTo }))
 * i.e. GET /api/auth/oauth/{provider}/start?mode=personal|business&returnTo=/dashboard
 *
 * The server comes back to the app with one of these query strings on "/" (or returnTo):
 *   signed in                 -> redirects to returnTo (default /dashboard), session cookie set
 *   needs contact address     -> /?verify=1&enrollment=<id>&masked=<a•••@d•••.org>&mode=<mode>
 *                                (open the Email verification dialog with that enrollment, then password is NOT needed
 *                                 for provider sign-ups: call POST /api/auth/signup/complete-provider; the extra
 *                                 `&provider=<id>` says which provider started it)
 * Linking from the account page returns to /account?linked=<id> or /account?link_error=<code>&provider=<id>
 *   problem                   -> /?error=<ProviderErrorCode>&provider=<id>
 */
export type ProviderErrorCode =
  | "access_denied" // person cancelled or denied consent
  | "state_invalid" // expired / replayed / other-browser callback
  | "provider_error" // provider failed or is disabled
  | "link_required" // that email already has an account: sign in there first, then link in Connected accounts
  | "not_configured"
  | "no_email" // the provider did not share an email address, so a new account cannot be started
  | "consumer_domain" // Business mode, but the provider's address is a personal mailbox (gmail.com...): retry as Personal
  | "identity_in_use"; // (linking) that provider account already belongs to someone else

/** POST /api/auth/signup/complete-provider  (provider sign-up after the contact address was verified) */
export type SignupCompleteProviderRequest = { enrollmentId: string; proof: string; remember: boolean; displayName?: string };
export type SignupCompleteProviderResponse = { ok: true } | Failure;

/** POST /api/auth/oauth/{provider}/link  [csrf] [fresh] -> { ok: true, url } then window.location.assign(url) */
export type LinkStartResponse = { ok: true; url: string } | Failure;

/**
 * POST /api/auth/oauth/{provider}/reauth  [csrf]  -> { ok: true, url } then window.location.assign(url)
 * For a person with no password whose recent-authentication window ended: they sign in again with a provider
 * that is ALREADY linked to them. Returns to /account?reauth=ok, or /account?reauth_error=<ProviderErrorCode>&provider=<id>.
 * (A person with a password uses POST /api/auth/reauth instead.)
 */
export type ReauthProviderResponse = { ok: true; url: string } | Failure;

/** POST /api/auth/identities/unlink  [csrf] [fresh] */
export type UnlinkRequest = { identityId: string };
export type UnlinkResponse = { ok: true } | (Failure & { code: "bad_request" | "recent_auth_required" | "forbidden" });

/* ----------------------------- account ----------------------------- */

/** POST /api/auth/reauth  [csrf]  - password check that refreshes "recent authentication" */
export type ReauthRequest = { password: string };
export type ReauthResponse = { ok: true } | Failure;

/** POST /api/auth/password/set  [csrf] [fresh] - add a password to a provider-only account */
export type PasswordSetRequest = { password: string };
export type PasswordSetResponse = { ok: true } | WeakPassword | Failure;

/**
 * Change a verified address safely (MAIL-06) [csrf] [fresh]   (LIVE)
 *   POST /api/account/email/change/start   { email, emailId? }  -> { ok, changeId, maskedEmail, resendAfterSeconds }
 *        emailId = which of the person's addresses to replace (default: their first login address)
 *   POST /api/account/email/change/confirm { changeId, code }    -> { ok }   (old address is notified;
 *        memberships that rested on a replaced work mailbox stay active only while still eligible)
 *
 * Add a separate WORK mailbox to the signed-in person (BIZ-04) [csrf] [fresh]   (LIVE)
 *   POST /api/account/email/add/start      { email }            -> same shape as above (free mailboxes -> consumer_domain)
 *   POST /api/account/email/add/confirm    { changeId, code }   -> { ok, company?: CompanyState }
 *
 * Remove an address [csrf] [fresh]   (LIVE)
 *   POST /api/account/email/remove         { emailId }          -> { ok }  (never the last way to sign in)
 *
 * Wrong/expired codes answer { ok:false, code: "incorrect" | "expired" | "superseded" | "locked" | "rate_limited" | "not_found" }.
 * An address that already belongs to someone else behaves exactly like a wrong code (nothing is revealed).
 */
export type AddressChangeStartRequest = { email: string; emailId?: string };
export type AddressChangeStartResponse = { ok: true; changeId: string; maskedEmail: string; resendAfterSeconds: number } | Failure;
export type AddressChangeConfirmRequest = { changeId: string; code: string };
export type AddressChangeConfirmResponse = { ok: true; company?: CompanyState } | (Failure & { attemptsLeft?: number });

/* ----------------------------- company access (Phase B, final shapes) ----------------------------- */

export type OrgDomain = {
  id: string;
  domain: string;
  status: "pending" | "verified" | "suspended" | "review";
  /** shown to the administrator, copyable */
  challenge?: { recordName: string; recordValue: string; expiresAt: number };
};

export type OrgMember = {
  userId: string;
  displayName: string | null;
  workEmail: string | null;
  role: "admin" | "member";
  status: "pending" | "active" | "suspended" | "removed";
};

export type OrgInvitation = { id: string; email: string; role: "admin" | "member"; expiresAt: number; consumedAt: number | null };

/**
 * LIVE. Access is decided on the server on EVERY call: the membership must be active, its work
 * mailbox still active + verified, and that mailbox's exact domain still a verified domain of the
 * company. A person without access (or a company that does not exist) gets the same 403 { code:"forbidden" }.
 * Domains can also be managed by the designated first administrator ("nominee") while the company is pending.
 * Domain endpoints also need recent authentication ([fresh]); on 401 recent_auth_required use reauth().
 *
 * Operator-only (onboarding team, header x-ops-token, NOT for the browser UI):
 *   POST /api/ops/orgs { name, domain, nomineeEmail } -> { ok, orgId, domain }   creates a PENDING company + DNS challenge
 *   POST /api/ops/orgs/{orgId}/domains/{domainId} { action: "suspend"|"reinstate"|"approve_review", reason }
 * First administrator = designation by the operator + nominee's verified work mailbox + verified domain (all three).
 *
 * All [csrf] [fresh] and only for an ACTIVE admin of that organization:
 *   GET  /api/orgs/{orgId}/domains                       -> { ok, domains: OrgDomain[] }
 *   POST /api/orgs/{orgId}/domains                       { domain }  -> { ok, domain: OrgDomain }  (creates the DNS challenge)
 *   POST /api/orgs/{orgId}/domains/{domainId}/check      -> { ok, status: OrgDomain["status"], message? }  ("Check DNS")
 *   GET  /api/orgs/{orgId}/members                       -> { ok, members: OrgMember[] }
 *   POST /api/orgs/{orgId}/members/{userId}              { action: "approve" | "reject" | "remove" | "set_role", role? } -> { ok }
 *   GET  /api/orgs/{orgId}/invitations                   -> { ok, invitations: OrgInvitation[] }
 *   POST /api/orgs/{orgId}/invitations                   { email, role } -> { ok, invitation: OrgInvitation }
 *   POST /api/orgs/{orgId}/invitations/{id}/revoke       -> { ok }
 * Invitation link in the email: {APP}/invite?token=...
 *   POST /api/invitations/accept   [csrf]  { token } -> { ok, orgName, role, status } (needs a signed-in person with a verified work mailbox)
 */
export type OrgListDomainsResponse = { ok: true; domains: OrgDomain[] } | Failure;
export type OrgMembersResponse = { ok: true; members: OrgMember[] } | Failure;
export type OrgInvitationsResponse = { ok: true; invitations: OrgInvitation[] } | Failure;
export type InvitationAcceptResponse =
  | { ok: true; orgName: string; role: "admin" | "member"; status: "active" | "pending" }
  | Failure;
