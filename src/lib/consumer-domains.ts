/**
 * Free personal mailbox providers and Apple private relay. A person using one of these is a PERSONAL user, never a
 * company address. Shared by the server (BIZ-03) and the sign-up screens so both give the same answer.
 * Start with this list and extend it as needed.
 */
export const CONSUMER_DOMAINS: ReadonlySet<string> = new Set([
  "gmail.com", "googlemail.com", "outlook.com", "outlook.in", "hotmail.com", "hotmail.co.uk", "live.com", "msn.com", "passport.com",
  "yahoo.com", "yahoo.co.uk", "yahoo.co.in", "ymail.com", "rocketmail.com", "icloud.com", "me.com", "mac.com", "aol.com",
  "proton.me", "protonmail.com", "pm.me", "gmx.com", "gmx.net", "gmx.de", "mail.com", "zoho.com", "zohomail.com", "yandex.com", "yandex.ru",
  "qq.com", "163.com", "126.com", "naver.com", "daum.net", "kakao.com", "hanmail.net", "line.me", "fastmail.com", "tutanota.com", "tuta.io",
  "privaterelay.appleid.com", "icloud.com.cn",
]);

/** True when the address ends with one of the free-mailbox domains (or a subdomain of one). */
export function isConsumerMailbox(email: string): boolean {
  const at = email.lastIndexOf("@");
  if (at < 0) return false;
  const domain = email.slice(at + 1).trim().toLowerCase();
  if (CONSUMER_DOMAINS.has(domain)) return true;
  const parts = domain.split(".");
  for (let i = 1; i < parts.length - 1; i++) if (CONSUMER_DOMAINS.has(parts.slice(i).join("."))) return true;
  return false;
}

/** A basic shape check for the sign-up screens (the server checks again, more strictly). */
export function looksLikeEmail(email: string): boolean {
  return /^[^\s@<>(),;:\\"[\]]{1,64}@[^\s@<>(),;:\\"[\]]+\.[^\s@<>(),;:\\"[\]]{2,}$/.test(email.trim());
}
