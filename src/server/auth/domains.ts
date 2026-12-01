import { parse } from "tldts";

/**
 * BIZ-03. Which domains may be treated as a COMPANY domain?
 *  - public suffixes (co.uk, com, github.io ...) are never company domains
 *  - free consumer mailboxes and Apple private-relay addresses are not company domains;
 *    offer Personal mode or a separate work address instead
 * The consumer list is a starting set; extend it as needed.
 */

const CONSUMER = new Set([
  "gmail.com", "googlemail.com", "outlook.com", "outlook.in", "hotmail.com", "hotmail.co.uk", "live.com", "msn.com", "passport.com",
  "yahoo.com", "yahoo.co.uk", "yahoo.co.in", "ymail.com", "rocketmail.com", "icloud.com", "me.com", "mac.com", "aol.com",
  "proton.me", "protonmail.com", "pm.me", "gmx.com", "gmx.net", "gmx.de", "mail.com", "zoho.com", "zohomail.com", "yandex.com", "yandex.ru",
  "qq.com", "163.com", "126.com", "naver.com", "daum.net", "kakao.com", "hanmail.net", "line.me", "fastmail.com", "tutanota.com", "tuta.io",
  "privaterelay.appleid.com", "icloud.com.cn",
]);

export type DomainKind = "company_candidate" | "consumer" | "public_suffix" | "invalid";

export function classifyDomain(domainKey: string): DomainKind {
  const d = domainKey.toLowerCase();
  if (CONSUMER.has(d)) return "consumer";
  const info = parse(d, { allowPrivateDomains: true });
  if (!info.domain || !info.publicSuffix) return "invalid";
  // The whole name is itself a public suffix (e.g. "co.uk"): nobody owns it.
  if (info.hostname === info.publicSuffix) return "public_suffix";
  // A subdomain of a consumer provider is still that provider.
  if (CONSUMER.has(info.domain)) return "consumer";
  return "company_candidate";
}

/** "mail.deftronic.org" -> "deftronic.org" (the registrable domain), or null. */
export function registrableDomain(domainKey: string): string | null {
  return parse(domainKey.toLowerCase(), { allowPrivateDomains: true }).domain ?? null;
}
