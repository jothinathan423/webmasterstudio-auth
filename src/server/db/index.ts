import fs from "node:fs";
import path from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { migrations } from "./migrations";

/**
 * SQL database (SQLite file for now; the schema is plain SQL and ports to
 * Postgres). node:sqlite is synchronous, which keeps transactions simple and
 * race-free: BEGIN IMMEDIATE takes the write lock for the whole block.
 *
 * Never await inside tx(). Do slow work (password hashing, sending email)
 * before or after the transaction.
 */

declare global {
  var __wmsDb: DatabaseSync | undefined;
}

function open(): DatabaseSync {
  const file = process.env.DATABASE_PATH || path.join(process.cwd(), "data", "webmasterstudio.db");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const database = new DatabaseSync(file);
  database.exec("PRAGMA journal_mode = WAL");
  database.exec("PRAGMA foreign_keys = ON");
  database.exec("PRAGMA busy_timeout = 5000");
  migrate(database);
  return database;
}

function migrate(database: DatabaseSync): void {
  database.exec("CREATE TABLE IF NOT EXISTS schema_migrations (id TEXT PRIMARY KEY, applied_at INTEGER NOT NULL)");
  const done = new Set(
    (database.prepare("SELECT id FROM schema_migrations").all() as { id: string }[]).map((r) => r.id),
  );
  for (const m of migrations) {
    if (done.has(m.id)) continue;
    database.exec("BEGIN");
    try {
      database.exec(m.sql);
      database.prepare("INSERT INTO schema_migrations (id, applied_at) VALUES (?, ?)").run(m.id, Date.now());
      database.exec("COMMIT");
    } catch (error) {
      database.exec("ROLLBACK");
      throw error;
    }
  }
}

export function db(): DatabaseSync {
  if (!globalThis.__wmsDb) globalThis.__wmsDb = open();
  return globalThis.__wmsDb;
}

type Param = SQLInputValue;

export function one<T>(sql: string, ...params: Param[]): T | undefined {
  return db().prepare(sql).get(...params) as T | undefined;
}

export function all<T>(sql: string, ...params: Param[]): T[] {
  return db().prepare(sql).all(...params) as T[];
}

/** Runs a write statement and returns how many rows it changed. */
export function run(sql: string, ...params: Param[]): number {
  return Number(db().prepare(sql).run(...params).changes);
}

/** Runs fn inside one all-or-nothing transaction. fn must be synchronous. */
export function tx<T>(fn: () => T): T {
  const database = db();
  database.exec("BEGIN IMMEDIATE");
  try {
    const result = fn();
    database.exec("COMMIT");
    return result;
  } catch (error) {
    try {
      database.exec("ROLLBACK");
    } catch {
      /* already rolled back */
    }
    throw error;
  }
}

export const now = (): number => Date.now();
export const newId = (): string => crypto.randomUUID();
