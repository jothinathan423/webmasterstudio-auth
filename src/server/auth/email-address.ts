import { domainToASCII } from "node:url";

/**
 * AUTH-04: one consistent comparison policy for signup, sign-in, recovery,
 * linking and invitations.
 *
 *  - address  : exactly what the person typed (kept for display and delivery)
 *  - local    : kept exactly as supplied (dots, plus tags and letter case are NOT changed)
 *  - domain   : lowercase ASCII (internationalized names become punycode)
 *  - key      : local + "@" + domain, the only form used to compare or look up
 *
 * So "Alex@Deftronic.ORG" and "Alex@deftronic.org" are the same record, while
 * "alex@..." and "Alex@..." and "alex+tag@..." are distinct mailboxes that are
 * never silently merged.
 */
export type ParsedEmail = { address: string; local: string; domain: string; key: string };

const LABEL = /^(?!-)[a-z0-9-]{1,63}(?<!-)$/;

export function parseEmail(input: string): ParsedEmail | null {
  if (typeof input !== "string") return null;
  const address = input.trim();
  if (address.length < 3 || address.length > 254) return null;
  if (/[\s\u0000-\u001f\u007f<>(),;:\\"[\]]/.test(address)) return null;
  const at = address.lastIndexOf("@");
  if (at <= 0 || at === address.length - 1) return null;
  const local = address.slice(0, at);
  if (local.length > 64 || local.includes("@") || local.startsWith(".") || local.endsWith(".") || local.includes("..")) return null;
  const domain = domainToASCII(address.slice(at + 1).toLowerCase());
  if (!domain || domain.length > 253 || !domain.includes(".")) return null;
  if (!domain.split(".").every((label) => LABEL.test(label))) return null;
  return { address, local, domain, key: `${local}@${domain}` };
}

/** Shows "a•••@d•••.org" so a code dialog can say where the code went without exposing the full address. */
export function maskEmail(address: string): string {
  const at = address.lastIndexOf("@");
  if (at < 1) return "your email";
  const local = address.slice(0, at);
  const domain = address.slice(at + 1);
  const dot = domain.lastIndexOf(".");
  const host = dot > 0 ? domain.slice(0, dot) : domain;
  const tld = dot > 0 ? domain.slice(dot) : "";
  return `${local[0]}•••@${host[0] ?? ""}•••${tld}`;
}
