import nodemailer from "nodemailer";
import { all, newId, now, one, run } from "../db";
import { isProd } from "../config";

/**
 * MAIL-04. Every message goes through a queue table (email_outbox):
 *  - a unique dedupe_key means a retry can never create a second message/challenge
 *  - the sender sends queued rows, records sent / failed, and retries a few times
 *  - transport: real SMTP when SMTP_HOST is set, otherwise the DEV transport that
 *    only keeps the message in the table so it can be read at /api/dev/outbox
 *    (never enabled in production)
 *
 * Needed for real delivery (see the setup guide): SMTP_HOST, SMTP_PORT, SMTP_USER,
 * SMTP_PASS and MAIL_FROM on a domain Deftronic controls, with SPF, DKIM and DMARC
 * aligned (and the sender registered with Apple's private relay).
 */

export type MailKind = "verify_code" | "account_exists" | "password_reset" | "password_changed" | "invitation" | "company_setup" | "address_change_code" | "address_changed_notice" | "signin_method_removed";

export type Mail = {
  kind: MailKind;
  to: string;
  subject: string;
  text: string;
  html: string;
  /** same key = same message; a retry of the same operation reuses it */
  dedupeKey: string;
};

const MAX_ATTEMPTS = 5;

let smtp: nodemailer.Transporter | null | undefined;
function transporter(): nodemailer.Transporter | null {
  if (smtp !== undefined) return smtp;
  const host = process.env.SMTP_HOST;
  smtp = host
    ? nodemailer.createTransport({
        host,
        port: Number(process.env.SMTP_PORT || 587),
        secure: process.env.SMTP_SECURE === "1",
        auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS ?? "" } : undefined,
      })
    : null;
  return smtp;
}

export function queueMail(mail: Mail): { id: string; duplicate: boolean } {
  const id = newId();
  const changes = run(
    `INSERT INTO email_outbox (id, kind, to_address, subject, body_text, body_html, dedupe_key, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(dedupe_key) DO NOTHING`,
    id,
    mail.kind,
    mail.to,
    mail.subject,
    mail.text,
    mail.html,
    mail.dedupeKey,
    now(),
  );
  if (changes === 0) {
    const existing = one<{ id: string }>("SELECT id FROM email_outbox WHERE dedupe_key = ?", mail.dedupeKey);
    return { id: existing?.id ?? id, duplicate: true };
  }
  return { id, duplicate: false };
}

type Row = { id: string; to_address: string; subject: string; body_text: string; body_html: string; attempts: number };

/** Sends queued messages. Safe to call often; a failed send is retried on the next call, up to 5 times. */
export async function flushOutbox(limit = 10): Promise<void> {
  const rows = all<Row>(
    "SELECT id, to_address, subject, body_text, body_html, attempts FROM email_outbox WHERE status = 'queued' ORDER BY created_at LIMIT ?",
    limit,
  );
  const mailer = transporter();
  for (const row of rows) {
    // Claim the row so two overlapping flushes cannot send it twice.
    const claimed = run("UPDATE email_outbox SET attempts = attempts + 1 WHERE id = ? AND status = 'queued' AND attempts = ?", row.id, row.attempts);
    if (claimed !== 1) continue;
    try {
      if (mailer) {
        await mailer.sendMail({
          from: process.env.MAIL_FROM || "WebMasterStudio <no-reply@localhost>",
          to: row.to_address,
          subject: row.subject,
          text: row.body_text,
          html: row.body_html,
        });
        run("UPDATE email_outbox SET status = 'sent', sent_at = ?, transport = 'smtp', last_error = NULL WHERE id = ?", now(), row.id);
      } else if (!isProd) {
        run("UPDATE email_outbox SET status = 'sent', sent_at = ?, transport = 'dev-outbox' WHERE id = ?", now(), row.id);
      } else {
        throw new Error("No mail transport configured (set SMTP_HOST).");
      }
    } catch (error) {
      const message = error instanceof Error ? error.message.slice(0, 300) : "send failed";
      const failed = row.attempts + 1 >= MAX_ATTEMPTS;
      run("UPDATE email_outbox SET status = ?, last_error = ? WHERE id = ?", failed ? "failed" : "queued", message, row.id);
    }
  }
}

/** Bounce / delivery events from the email vendor's webhook. */
export function recordDelivery(dedupeKeyOrId: string, event: "delivered" | "bounced"): void {
  const column = event === "delivered" ? "delivered_at" : "bounced_at";
  run(
    `UPDATE email_outbox SET ${column} = ?, status = CASE WHEN ? = 'bounced' THEN 'bounced' ELSE status END WHERE id = ? OR dedupe_key = ?`,
    now(),
    event,
    dedupeKeyOrId,
    dedupeKeyOrId,
  );
}

/** Dev only: lets a developer read the codes and links the app "sent". */
export function recentMail(limit = 20): { id: string; kind: string; to: string; subject: string; text: string; status: string; createdAt: number }[] {
  return all<{ id: string; kind: string; to_address: string; subject: string; body_text: string; status: string; created_at: number }>(
    "SELECT id, kind, to_address, subject, body_text, status, created_at FROM email_outbox ORDER BY created_at DESC LIMIT ?",
    limit,
  ).map((r) => ({ id: r.id, kind: r.kind, to: r.to_address, subject: r.subject, text: r.body_text, status: r.status, createdAt: r.created_at }));
}
