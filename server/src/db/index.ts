import Database, { type Database as DatabaseType } from "better-sqlite3";
import { mkdirSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { config } from "../config.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR = join(__dirname, "migrations");

mkdirSync(dirname(config.databasePath), { recursive: true });
export const db: DatabaseType = new Database(config.databasePath);
if (config.databasePath !== ":memory:" && (db.pragma("page_count", { simple: true }) as number) === 0) {
  db.pragma("auto_vacuum = INCREMENTAL");
}
db.pragma("journal_mode = WAL");
db.pragma("synchronous = NORMAL");
db.pragma("foreign_keys = ON");
db.pragma("busy_timeout = 5000");
db.pragma("temp_store = MEMORY");
db.pragma("cache_size = -65536");
db.pragma("journal_size_limit = 67108864");

if (config.databasePath !== ":memory:") {
  const walTimer = setInterval(() => {
    if (!db.open) return;
    try {
      db.pragma("wal_checkpoint(PASSIVE)");
    } catch { /* Best-effort periodic checkpoint; SQLite autocheckpoint remains active. */ }
  }, 10 * 60_000);
  walTimer.unref();
}

function ensureMigrationsTable(): void {
  db.exec(
    `CREATE TABLE IF NOT EXISTS _migrations (
      name TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    )`,
  );
}

export function runMigrations(): void {
  ensureMigrationsTable();

  const applied = new Set(
    db.prepare<[], { name: string }>("SELECT name FROM _migrations").all().map((row) => row.name),
  );

  const files = readdirSync(MIGRATIONS_DIR)
    .filter((file) => file.endsWith(".sql"))
    .sort();

  for (const file of files) {
    if (applied.has(file)) continue;
    const sql = readFileSync(join(MIGRATIONS_DIR, file), "utf8");
    const applyMigration = db.transaction(() => {
      db.exec(sql);
      db.prepare("INSERT INTO _migrations (name) VALUES (?)").run(file);
    });
    applyMigration();
    console.log(`[db] applied migration ${file}`);
  }
}

export function hasAnyUser(): boolean {
  const row = db.prepare("SELECT COUNT(*) AS count FROM users").get() as { count: number };
  return row.count > 0;
}
