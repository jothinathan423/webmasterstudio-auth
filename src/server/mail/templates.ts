import { appUrl, CODE } from "../config";

/** English templates (MAIL-04): verification, invitation, password reset and address-change notices. */

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);

function layout(title: string, bodyHtml: string): string {
  return `<!doctype html><html><body style="margin:0;background:#f3f6fb;font-family:Segoe UI,Arial,sans-serif;color:#0b1b3a">
<div style="max-width:520px;margin:24px auto;background:#fff;border-radius:14px;padding:28px;border:1px solid #dbe4f3">
<p style="margin:0 0 4px;font-size:13px;color:#4a6491;letter-spacing:.04em">WEBMASTERSTUDIO</p>
<h1 style="margin:0 0 16px;font-size:20px">${esc(title)}</h1>${bodyHtml}
<p style="margin:24px 0 0;font-size:12px;color:#6b7f9e">Deftronic S.R.L. If this was not you, you can ignore this email.</p>
</div></body></html>`;
}

const minutes = Math.round(CODE.ttlMs / 60_000);

export function verifyCodeMail(code: string, purpose: "personal" | "work", address: string) {
  const what = purpose === "work" ? "work email address" : "email address";
  return {
    subject: `Your WebMasterStudio code: ${code}`,
    text: `Your WebMasterStudio verification code for ${address} is ${code}.\n\nIt works for ${minutes} minutes and only once. We will never ask you to share it.\n\nIf you did not ask for this, ignore this email.`,
    html: layout(
      `Verify your ${what}`,
      `<p style="margin:0 0 12px">Enter this code to verify <b>${esc(address)}</b>:</p>
       <p style="font-size:32px;letter-spacing:8px;font-weight:700;margin:12px 0;color:#0a3cc0">${esc(code)}</p>
       <p style="margin:0;color:#4a6491;font-size:14px">It works for ${minutes} minutes and only once. We will never ask you to share it.</p>`,
    ),
  };
}

/** Sent instead of a code when the address already has an account, so the public response stays neutral. */
export function accountExistsMail(address: string) {
  const url = `${appUrl()}/`;
  return {
    subject: "Someone tried to create a WebMasterStudio account with your email",
    text: `Someone asked to create a WebMasterStudio account with ${address}, but you already have one.\n\nSign in: ${url}\nForgot your password? Use "Forgot password?" on the sign-in page.\n\nIf this was not you, no action is needed.`,
    html: layout(
      "You already have an account",
      `<p style="margin:0 0 12px">Someone asked to create a WebMasterStudio account with <b>${esc(address)}</b>, but an account already exists.</p>
       <p style="margin:0 0 12px"><a href="${url}" style="color:#0a3cc0">Sign in</a>, or use "Forgot password?" on the sign-in page.</p>
       <p style="margin:0;color:#4a6491;font-size:14px">If this was not you, no action is needed.</p>`,
    ),
  };
}

export function passwordResetMail(link: string, address: string) {
  return {
    subject: "Reset your WebMasterStudio password",
    text: `Use this link to choose a new password for ${address}:\n\n${link}\n\nIt works once and expires in 30 minutes. After the reset you will be signed out everywhere and asked to sign in again. If you did not ask for this, ignore this email.`,
    html: layout(
      "Reset your password",
      `<p style="margin:0 0 16px">Choose a new password for <b>${esc(address)}</b>.</p>
       <p style="margin:0 0 16px"><a href="${esc(link)}" style="background:#0a3cc0;color:#fff;padding:12px 20px;border-radius:10px;text-decoration:none;font-weight:600">Choose a new password</a></p>
       <p style="margin:0;color:#4a6491;font-size:14px">The link works once and expires in 30 minutes. After the reset you will be signed out everywhere.</p>`,
    ),
  };
}

/** For an account that only signs in with a provider: a code or link must not add a password. */
export function providerOnlyRecoveryMail(address: string) {
  const url = `${appUrl()}/`;
  return {
    subject: "How to get back into your WebMasterStudio account",
    text: `We received a password reset request for ${address}, but this account has no password. It signs in with a linked provider (for example Google or Microsoft).\n\nSign in with that provider: ${url}\nAfter signing in you can add a password from your account page.\n\nIf this was not you, no action is needed.`,
    html: layout(
      "Sign in with your linked account",
      `<p style="margin:0 0 12px">We received a password reset request for <b>${esc(address)}</b>, but this account has no password. It signs in with a linked provider.</p>
       <p style="margin:0 0 12px"><a href="${url}" style="color:#0a3cc0">Go to sign in</a> and choose your provider. You can add a password from your account page afterwards.</p>`,
    ),
  };
}

export function passwordChangedMail(address: string) {
  return {
    subject: "Your WebMasterStudio password was changed",
    text: `The password for ${address} was just changed and all sessions were signed out. If this was not you, reset your password now: ${appUrl()}/ and contact support.`,
    html: layout(
      "Your password was changed",
      `<p style="margin:0">The password for <b>${esc(address)}</b> was just changed and all sessions were signed out. If this was not you, reset your password right away and contact support.</p>`,
    ),
  };
}

/** SEC-06: a header value must never contain line breaks (email header injection). */
const oneLine = (s: string) => s.replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, " ").slice(0, 120);

export function invitationMail(link: string, orgNameRaw: string, role: string, inviter: string | null) {
  const orgName = oneLine(orgNameRaw);
  return {
    subject: `You are invited to ${orgName} on WebMasterStudio`,
    text: `${inviter ?? "An administrator"} invited you to join ${orgName} as ${role}.\n\nAccept the invitation: ${link}\n\nYou will need to verify this work email address. The invitation works once and expires in 7 days.`,
    html: layout(
      `Join ${orgName}`,
      `<p style="margin:0 0 16px">${esc(inviter ?? "An administrator")} invited you to join <b>${esc(orgName)}</b> as <b>${esc(role)}</b>.</p>
       <p style="margin:0 0 16px"><a href="${esc(link)}" style="background:#0a3cc0;color:#fff;padding:12px 20px;border-radius:10px;text-decoration:none;font-weight:600">Accept invitation</a></p>
       <p style="margin:0;color:#4a6491;font-size:14px">You will need to verify this work email address. The invitation works once and expires in 7 days.</p>`,
    ),
  };
}

export function addressChangeNoticeMail(oldAddress: string, newAddress: string) {
  return {
    subject: "Your WebMasterStudio email address was changed",
    text: `The sign-in/recovery email for your account was changed from ${oldAddress} to ${newAddress}. If this was not you, contact support immediately.`,
    html: layout(
      "Your email address was changed",
      `<p style="margin:0">The email for your account was changed from <b>${esc(oldAddress)}</b> to <b>${esc(newAddress)}</b>. If this was not you, contact support immediately.</p>`,
    ),
  };
}

/** Security notice: a sign-in method (a linked provider) was removed from the account. */
export function signInMethodRemovedMail(address: string, providerLabel: string) {
  const url = `${appUrl()}/`;
  return {
    subject: `${providerLabel} was removed from your WebMasterStudio account`,
    text: `${providerLabel} was just unlinked from your WebMasterStudio account (${address}), so it can no longer be used to sign in.\n\nIf this was you, no action is needed.\n\nIf this was not you, reset your password right away and contact support: ${url}`,
    html: layout(
      `${providerLabel} was removed from your account`,
      `<p style="margin:0 0 12px"><b>${esc(providerLabel)}</b> was just unlinked from your WebMasterStudio account (<b>${esc(address)}</b>), so it can no longer be used to sign in.</p>
       <p style="margin:0 0 12px">If this was you, no action is needed.</p>
       <p style="margin:0;color:#4a6491;font-size:14px">If this was not you, <a href="${url}" style="color:#0a3cc0">reset your password</a> right away and contact support.</p>`,
    ),
  };
}

/** Sent to the nominated first administrator when the operator creates their company. */
export function companySetupMail(link: string, orgNameRaw: string, domain: string, address: string) {
  const orgName = oneLine(orgNameRaw);
  const home = `${appUrl()}/`;
  return {
    subject: `Set up ${orgName} on WebMasterStudio`,
    text:
      `${orgName} has been set up on WebMasterStudio and ${address} is named as its first administrator.

` +
      `1. Go to ${home} and choose Business email.
` +
      `2. Sign up with ${address} and confirm the code we email to that inbox.
` +
      `3. Open the company set-up page: ${link}
` +
      `4. Add the DNS TXT record shown there for ${domain}, wait a few minutes, then click Check DNS.

` +
      `When the domain shows Verified you become the administrator and can invite your team. If you did not expect this email, ignore it: nothing happens until you complete these steps.`,
    html: layout(
      `Set up ${orgName}`,
      `<p style="margin:0 0 12px"><b>${esc(orgName)}</b> has been set up on WebMasterStudio and <b>${esc(address)}</b> is named as its first administrator.</p>
       <ol style="margin:0 0 16px;padding-left:20px;color:#1b2a4a">
         <li>Open WebMasterStudio and choose <b>Business email</b>.</li>
         <li>Sign up with <b>${esc(address)}</b> and confirm the code we email to that inbox.</li>
         <li>Open the company set-up page with the button below.</li>
         <li>Add the DNS TXT record shown there for <b>${esc(domain)}</b>, wait a few minutes, then click <b>Check DNS</b>.</li>
       </ol>
       <p style="margin:0 0 16px"><a href="${esc(link)}" style="background:#0a3cc0;color:#fff;padding:12px 20px;border-radius:10px;text-decoration:none;font-weight:600">Open company set-up</a></p>
       <p style="margin:0;color:#4a6491;font-size:14px">When the domain shows Verified you become the administrator and can invite your team. If you did not expect this email, ignore it: nothing happens until you complete these steps.</p>`,
    ),
  };
}
