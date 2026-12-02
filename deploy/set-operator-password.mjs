// Sets (or changes) the operator sign-in used by the /operator screen.
//
//   node deploy\set-operator-password.mjs <username> <password>
//
// Writes OPERATOR_USERNAME and OPERATOR_PASSWORD_HASH_B64 into .env.local (which git ignores). Only an Argon2id
// hash of the password is stored, never the password. Restart the app afterwards (deploy\redeploy.ps1).
import fs from "node:fs";
import path from "node:path";
import { hash } from "@node-rs/argon2";

const [username, password] = process.argv.slice(2);
if (!username || !password) {
  console.error("Usage: node deploy\\set-operator-password.mjs <username> <password>");
  process.exit(1);
}
if ([...password.normalize("NFKC")].length < 12) {
  console.error("Use a password of at least 12 characters.");
  process.exit(1);
}

// Same settings and normalisation as src/server/auth/password.ts, so the app can verify it.
const hashed = await hash(password.normalize("NFKC"), { memoryCost: 19456, timeCost: 2, parallelism: 1 });
const b64 = Buffer.from(hashed, "utf8").toString("base64"); // base64 so "$" in the hash is not treated as a variable

const file = path.join(process.cwd(), ".env.local");
let text = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
const keep = text.split(/\r?\n/).filter((l) => !/^\s*OPERATOR_(USERNAME|PASSWORD_HASH_B64)\s*=/.test(l));
while (keep.length && keep[keep.length - 1] === "") keep.pop();
keep.push(`OPERATOR_USERNAME=${username}`, `OPERATOR_PASSWORD_HASH_B64=${b64}`, "");
fs.writeFileSync(file, keep.join("\n"), "utf8");
console.log(`Operator sign-in saved for "${username}" in .env.local. Restart the app to use it.`);
