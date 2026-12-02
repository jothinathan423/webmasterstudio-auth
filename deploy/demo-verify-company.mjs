// DEMO ONLY. Marks a company's domain as verified WITHOUT a real DNS record, then makes the nominated first
// administrator an active administrator. It does exactly what the app does after a successful "Check DNS",
// minus the DNS lookup. Never use it for a real customer: the DNS proof is what proves the company owns the domain.
//
//   node deploy\demo-verify-company.mjs softsuave.org
//
// Reads data\prod.db by default (set DATABASE_PATH to use another file). Safe to run while the app is running.
import { DatabaseSync } from "node:sqlite";
import crypto from "node:crypto";
import path from "node:path";

const domain = (process.argv[2] || "").trim().toLowerCase();
if (!domain) {
  console.error("Usage: node deploy\\demo-verify-company.mjs <company-domain>");
  process.exit(1);
}
const file = process.env.DATABASE_PATH || path.join(process.cwd(), "data", "prod.db");
const db = new DatabaseSync(file);
db.exec("PRAGMA foreign_keys = ON");
db.exec("PRAGMA busy_timeout = 5000");
const id = () => crypto.randomUUID();
const now = Date.now();

const org = db
  .prepare(
    `SELECT o.id, o.name, o.status, o.nominee_email_key FROM organizations o
       JOIN organization_domains d ON d.org_id = o.id
      WHERE d.domain_key = ? ORDER BY o.created_at DESC LIMIT 1`,
  )
  .get(domain);
if (!org) throw new Error(`No company found for ${domain}. Create it first.`);
if (!org.nominee_email_key) throw new Error("This company has no nominated administrator.");

const email = db
  .prepare(
    `SELECT id, user_id FROM user_emails
      WHERE address_key = ? AND status = 'active' AND verified_at IS NOT NULL AND purpose = 'work'`,
  )
  .get(org.nominee_email_key);
if (!email) throw new Error(`${org.nominee_email_key} has not signed up and verified its work email yet. Do that first.`);

db.exec("BEGIN IMMEDIATE");
try {
  db.prepare("UPDATE domain_challenges SET verified_at = ? WHERE org_id = ? AND domain_key = ? AND verified_at IS NULL AND superseded_at IS NULL").run(now, org.id, domain);
  db.prepare("UPDATE organization_domains SET status = 'verified', verified_at = ? WHERE org_id = ? AND domain_key = ?").run(now, org.id, domain);

  const existing = db.prepare("SELECT id FROM memberships WHERE user_id = ? AND org_id = ?").get(email.user_id, org.id);
  if (existing) {
    db.prepare("UPDATE memberships SET role = 'admin', status = 'active', work_email_id = ?, source = 'first_admin', updated_at = ? WHERE id = ?").run(email.id, now, existing.id);
  } else {
    db.prepare(
      `INSERT INTO memberships (id, user_id, org_id, role, status, work_email_id, source, created_at, updated_at)
       VALUES (?, ?, ?, 'admin', 'active', ?, 'first_admin', ?, ?)`,
    ).run(id(), email.user_id, org.id, email.id, now, now);
  }
  db.prepare("UPDATE organizations SET status = 'active', first_admin_user_id = ? WHERE id = ?").run(email.user_id, org.id);
  const audit = db.prepare("INSERT INTO audit_events (id, ts, type, user_id, ref, ip_hash, meta) VALUES (?, ?, ?, ?, ?, NULL, ?)");
  audit.run(id(), now, "org_domain_verified", null, org.id, JSON.stringify({ domain, demo: true }));
  audit.run(id(), now, "first_admin_granted", email.user_id, org.id, JSON.stringify({ demo: true }));
  db.exec("COMMIT");
} catch (error) {
  db.exec("ROLLBACK");
  throw error;
}
console.log(`Done. ${org.name}: domain ${domain} marked verified, ${org.nominee_email_key} is now an active administrator.`);
console.log("Sign in as that email: the dashboard shows the company with an admin panel link.");
