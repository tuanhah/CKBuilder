import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { WEEK07_ROOT } from "./config.js";

export const MIGRATIONS_DIR = path.join(WEEK07_ROOT, "database", "migrations");

export class AppDatabase {
  readonly db: DatabaseSync;
  readonly dbPath: string;

  constructor(dbPath: string) {
    this.dbPath = dbPath;
    if (dbPath !== ":memory:") {
      fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    this.db.exec("PRAGMA foreign_keys = ON;");
    if (dbPath !== ":memory:") {
      this.db.exec("PRAGMA journal_mode = WAL;");
    }
  }

  migrate(): string[] {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version TEXT PRIMARY KEY,
        applied_at INTEGER NOT NULL
      );
    `);

    const appliedRows = this.db
      .prepare("SELECT version FROM schema_migrations ORDER BY version ASC")
      .all() as Array<{ version: string }>;
    const applied = new Set(appliedRows.map((r) => r.version));

    const files = fs
      .readdirSync(MIGRATIONS_DIR)
      .filter((f) => f.endsWith(".sql"))
      .sort();

    for (const file of files) {
      if (applied.has(file)) continue;
      const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), "utf8");
      this.db.exec("BEGIN");
      try {
        this.db.exec(sql);
        this.db
          .prepare("INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)")
          .run(file, Date.now());
        this.db.exec("COMMIT");
        applied.add(file);
      } catch (err) {
        this.db.exec("ROLLBACK");
        throw err;
      }
    }

    return Array.from(applied).sort();
  }

  // Seed local demo users without overwriting existing rows.
  seedDemoUsers(): void {
    const now = Date.now();
    const stmt = this.db.prepare(`
      INSERT OR IGNORE INTO users (id, role, display_name, wallet_address, is_demo, created_at)
      VALUES (?, ?, ?, ?, 1, ?)
    `);
    stmt.run("demo-organiser", "organiser", "Demo Organiser (Local)", null, now);
    stmt.run("demo-attendee", "attendee", "Demo Attendee (Local)", null, now);
    stmt.run("demo-merchant", "merchant", "Demo On-site Merchant (Local)", null, now);
  }

  listAppliedMigrations(): string[] {
    const rows = this.db
      .prepare("SELECT version FROM schema_migrations ORDER BY version ASC")
      .all() as Array<{ version: string }>;
    return rows.map((r) => r.version);
  }

  logAudit(
    actorRole: string,
    action: string,
    entityType: string,
    entityId: string,
    detail: Record<string, unknown>
  ): void {
    this.db
      .prepare(
        "INSERT INTO audit_logs (actor_role, action, entity_type, entity_id, detail_json, created_at) VALUES (?, ?, ?, ?, ?, ?)"
      )
      .run(actorRole, action, entityType, entityId, JSON.stringify(detail), Date.now());
  }

  close(): void {
    this.db.close();
  }
}
