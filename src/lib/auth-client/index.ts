import type {
  AddressChangeConfirmRequest,
  AddressChangeConfirmResponse,
  AddressChangeStartRequest,
  AddressChangeStartResponse,
  EmailChangeRequest,
  EmailChangeResponse,
  EmailMode,
  EmailResendResponse,
  EmailStartResponse,
  EmailVerifyResponse,
  Failure,
  InvitationAcceptResponse,
  LinkStartResponse,
  ReauthProviderResponse,
  OrgDomain,
  OrgInvitationsResponse,
  OrgListDomainsResponse,
  OrgMembersResponse,
  PasswordSetResponse,
  ProvidersResponse,
  ReauthResponse,
  RecoveryRequestResponse,
  RecoveryResetResponse,
  SessionInfo,
  SignInResponse,
  SignOutResponse,
  SignupCompleteProviderResponse,
  SignupCompleteResponse,
  UnlinkResponse,
} from "./contract";

export * from "./contract";

/**
 * Typed client for the auth API (owned by Claude). The UI calls only these
 * functions: they add the JSON headers and the CSRF token, and they never throw;
 * a network problem comes back as { ok: false, code: "unavailable" }.
 */

let csrfToken: string | null = null;

const unavailable: Failure = { ok: false, code: "unavailable" };

async function request<T>(method: "GET" | "POST", path: string, body?: unknown, withCsrf = false): Promise<T> {
  try {
    const headers: Record<string, string> = {};
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (withCsrf) {
      if (!csrfToken) await getAuthSession();
      if (csrfToken) headers["x-csrf-token"] = csrfToken;
    }
    const res = await fetch(path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: "same-origin",
      cache: "no-store",
    });
    const data = (await res.json().catch(() => null)) as T | null;
    return data ?? (unavailable as T);
  } catch {
    return unavailable as T;
  }
}

const post = <T>(path: string, body: unknown, withCsrf = false) => request<T>("POST", path, body ?? {}, withCsrf);

/* ------------------------------ session ------------------------------ */

export async function getAuthSession(): Promise<SessionInfo> {
  const data = await request<SessionInfo>("GET", "/api/auth/session");
  csrfToken = data && "authenticated" in data && data.authenticated ? data.csrf : null;
  return data && "authenticated" in data ? data : { authenticated: false };
}

export async function signOut(): Promise<SignOutResponse> {
  const result = await post<SignOutResponse>("/api/auth/signout", {}, true);
  csrfToken = null;
  return result ?? { ok: true };
}

/* ------------------------------ email verification ------------------------------ */

export const emailStart = (email: string, mode: EmailMode) => post<EmailStartResponse>("/api/auth/email/start", { email, mode });
export const emailVerify = (enrollmentId: string, code: string) => post<EmailVerifyResponse>("/api/auth/email/verify", { enrollmentId, code });
export const emailResend = (enrollmentId: string) => post<EmailResendResponse>("/api/auth/email/resend", { enrollmentId });
export const emailChange = (req: EmailChangeRequest) => post<EmailChangeResponse>("/api/auth/email/change", req);

/* ------------------------------ sign up / in ------------------------------ */

export const signupComplete = (enrollmentId: string, proof: string, password: string, remember: boolean, displayName?: string) =>
  post<SignupCompleteResponse>("/api/auth/signup/complete", { enrollmentId, proof, password, remember, displayName });

export const signupCompleteProvider = (enrollmentId: string, proof: string, remember: boolean, displayName?: string) =>
  post<SignupCompleteProviderResponse>("/api/auth/signup/complete-provider", { enrollmentId, proof, remember, displayName });

export const signIn = (email: string, password: string, remember: boolean, mode?: EmailMode) =>
  post<SignInResponse>("/api/auth/signin", { email, password, remember, ...(mode ? { mode } : {}) });

/* ------------------------------ recovery ------------------------------ */

export const recoveryRequest = (email: string) => post<RecoveryRequestResponse>("/api/auth/recovery/request", { email });
export const recoveryReset = (token: string, password: string) => post<RecoveryResetResponse>("/api/auth/recovery/reset", { token, password });

/* ------------------------------ providers ------------------------------ */

export const getProviders = () => request<ProvidersResponse>("GET", "/api/auth/providers");

/** Full-page redirect target. Use: window.location.assign(providerStartUrl("google", { mode: "personal" })) */
export function providerStartUrl(provider: string, opts: { mode?: EmailMode; returnTo?: string; remember?: boolean } = {}): string {
  const q = new URLSearchParams({ mode: opts.mode ?? "personal", returnTo: opts.returnTo ?? "/dashboard", remember: opts.remember ? "1" : "0" });
  return `/api/auth/oauth/${encodeURIComponent(provider)}/start?${q.toString()}`;
}

export const linkProvider = (provider: string) => post<LinkStartResponse>(`/api/auth/oauth/${encodeURIComponent(provider)}/link`, {}, true);
export const reauthWithProvider = (provider: string) => post<ReauthProviderResponse>(`/api/auth/oauth/${encodeURIComponent(provider)}/reauth`, {}, true);
export const unlinkIdentity = (identityId: string) => post<UnlinkResponse>("/api/auth/identities/unlink", { identityId }, true);

/* ------------------------------ account ------------------------------ */

export const reauth = (password: string) => post<ReauthResponse>("/api/auth/reauth", { password }, true);
export const setPassword = (password: string) => post<PasswordSetResponse>("/api/auth/password/set", { password }, true);
export const addressChangeStart = (req: AddressChangeStartRequest) => post<AddressChangeStartResponse>("/api/account/email/change/start", req, true);
export const addressChangeConfirm = (req: AddressChangeConfirmRequest) => post<AddressChangeConfirmResponse>("/api/account/email/change/confirm", req, true);

/** BIZ-04: verify a separate work mailbox for the signed-in person. Confirm with confirmAddressChange-style code. */
export const addWorkEmailStart = (email: string) => post<AddressChangeStartResponse>("/api/account/email/add/start", { email }, true);
export const addWorkEmailConfirm = (req: AddressChangeConfirmRequest) => post<AddressChangeConfirmResponse>("/api/account/email/add/confirm", req, true);
export const removeEmail = (emailId: string) => post<{ ok: true } | Failure>("/api/account/email/remove", { emailId }, true);

/* ------------------------------ company access ------------------------------ */

const org = (orgId: string) => `/api/orgs/${encodeURIComponent(orgId)}`;

export const orgDomains = (orgId: string) => request<OrgListDomainsResponse>("GET", `${org(orgId)}/domains`);
export const orgAddDomain = (orgId: string, domain: string) => post<{ ok: true; domain: OrgDomain } | Failure>(`${org(orgId)}/domains`, { domain }, true);
export const orgCheckDomain = (orgId: string, domainId: string) =>
  post<{ ok: true; status: OrgDomain["status"]; message?: string } | Failure>(`${org(orgId)}/domains/${encodeURIComponent(domainId)}/check`, {}, true);
export const orgMembers = (orgId: string) => request<OrgMembersResponse>("GET", `${org(orgId)}/members`);
export const orgMemberAction = (orgId: string, userId: string, action: "approve" | "reject" | "remove" | "set_role", role?: "admin" | "member") =>
  post<{ ok: true } | Failure>(`${org(orgId)}/members/${encodeURIComponent(userId)}`, { action, role }, true);
export const orgInvitations = (orgId: string) => request<OrgInvitationsResponse>("GET", `${org(orgId)}/invitations`);
export const orgInvite = (orgId: string, email: string, role: "admin" | "member") =>
  post<{ ok: true } | Failure>(`${org(orgId)}/invitations`, { email, role }, true);
export const orgRevokeInvitation = (orgId: string, invitationId: string) =>
  post<{ ok: true } | Failure>(`${org(orgId)}/invitations/${encodeURIComponent(invitationId)}/revoke`, {}, true);
export const acceptInvitation = (token: string) => post<InvitationAcceptResponse>("/api/invitations/accept", { token }, true);
