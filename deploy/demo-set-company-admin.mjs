// DEMO ONLY. Makes one person the administrator of an existing company, creating their account if needed.
//
//   node deploy\demo-set-company-admin.mjs <company-domain> <work-email> <display-name> <password>
//
// - The work email must be on the company domain, and is recorded as already verified (no code is sent).
// - The password is stored only as an Argon2id hash, the same way the app stores it.
// - Any other active administrator of that company is removed from it (their account stays).
// Real customers get this through the operator screen, the email code and the DNS proof instead.
import { DatabaseSync } from "node:sqlite";
import crypto from "node:crypto";
import path from "node:path";
import { hash } from "@node-rs/argon2";

const [domainArg, emailArg, nameArg, password] = process.argv.slice(2);
if (!domainArg || !emailArg || !nameArg || !password) {
  console.error("Usage: node deploy\\demo-set-company-admin.mjs <company-domain> <work-email> <display-name> <password>");
  process.exit(1);
}
if ([...password.normalize("NFKC")].length < 15) {
  console.error("Use a password of at least 15 characters (the app's own rule).");
  process.exit(1);
}
const domain = domainArg.trim().toLowerCase();
const address = emailArg.trim();
const at = address.lastIndexOf("@");
const emailDomain = address.slice(at + 1).toLowerCase();
if (at < 1 || emailDomain !== domain) throw new Error(`The email must end with @${domain}.`);
const key = `${address.slice(0, at)}@${emailDomain}`; // same comparison form as the app: local part as typed, lowercase domain

const file = process.env.DATABASE_PATH || path.join(process.cwd(), "data", "prod.db");
const db = new DatabaseSync(file);
db.exec("PRAGMA foreign_keys = ON");
db.exec("PRAGMA busy_timeout = 5000");
const id = () => crypto.randomUUID();
const now = Date.now();

const org = db
  .prepare(
    `SELECT o.id, o.name FROM organizations o JOIN organization_domains d ON d.org_id = o.id
      WHERE d.domain_key = ? AND d.status = 'verified' ORDER BY o.created_at DESC LIMIT 1`,
  )
  .get(domain);
if (!org) throw new Error(`No company with a verified domain ${domain}.`);

const passwordHash = await hash(password.normalize("NFKC"), { memoryCost: 19456, timeCost: 2, parallelism: 1 });

db.exec("BEGIN IMMEDIATE");
try {
  let email = db.prepare("SELECT id, user_id FROM user_emails WHERE address_key = ? AND status = 'active'").get(key);
  let userId;
  let emailId;
  if (email) {
    userId = email.user_id;
    emailId = email.id;
    db.prepare("UPDATE user_emails SET verified_at = COALESCE(verified_at, ?), purpose = 'work' WHERE id = ?").run(now, emailId);
    db.prepare("UPDATE users SET display_name = ?, password_hash = ?, password_set_at = ?, updated_at = ? WHERE id = ?").run(nameArg, passwordHash, now, now, userId);
  } else {
    userId = id();
    emailId = id();
    db.prepare("INSERT INTO users (id, display_name, password_hash, password_set_at, status, created_at, updated_at) VALUES (?, ?, ?, ?, 'active', ?, ?)").run(userId, nameArg, passwordHash, now, now, now);
    db.prepare(
      `INSERT INTO user_emails (id, user_id, address, address_key, domain_key, purpose, verified_at, is_login, is_recovery, status, created_at)
       VALUES (?, ?, ?, ?, ?, 'work', ?, 1, 1, 'active', ?)`,
    ).run(emailId, userId, address, key, emailDomain, now, now);
  }

  // The new administrator.
  const existing = db.prepare("SELECT id FROM memberships WHERE user_id = ? AND org_id = ?").get(userId, org.id);
  if (existing) {
    db.prepare("UPDATE memberships SET role = 'admin', status = 'active', work_email_id = ?, source = 'approval', updated_at = ? WHERE id = ?").run(emailId, now, existing.id);
  } else {
    db.prepare(
      `INSERT INTO memberships (id, user_id, org_id, role, status, work_email_id, source, created_at, updated_at)
       VALUES (?, ?, ?, 'admin', 'active', ?, 'approval', ?, ?)`,
    ).run(id(), userId, org.id, emailId, now, now);
  }
  // Replace: every other active administrator of this company is removed from it.
  const removed = db
    .prepare("UPDATE memberships SET status = 'removed', updated_at = ? WHERE org_id = ? AND role = 'admin' AND status = 'active' AND user_id <> ?")
    .run(now, org.id, userId).changes;
  // Their sessions are not touched, but the next company request fails because the membership is gone.
  db.prepare("UPDATE organizations SET status = 'active', first_admin_user_id = ?, nominee_email = ?, nominee_email_key = ? WHERE id = ?").run(userId, address, key, org.id);
  db.prepare("INSERT INTO audit_events (id, ts, type, user_id, ref, ip_hash, meta) VALUES (?, ?, 'org_admin_changed', ?, ?, NULL, ?)").run(
    id(), now, userId, org.id, JSON.stringify({ demo: true, removedAdmins: Number(removed) }),
  );
  db.exec("COMMIT");
  console.log(`Done. ${address} ("${nameArg}") is now the administrator of ${org.name}. Previous administrators removed from it: ${removed}.`);
} catch (error) {
  db.exec("ROLLBACK");
  throw error;
}
