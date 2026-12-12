import { readdirSync, readFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Db } from "./index.js";

// Plain SQL files, applied in name order. No ORM, so the migration is the schema.
const migrationsDir = join(dirname(fileURLToPath(import.meta.url)), "../../migrations");

export function migrationFiles(): string[] {
  return readdirSync(migrationsDir)
    .filter((name) => name.endsWith(".sql"))
    .sort()
    .map((name) => join(migrationsDir, name));
}

// Split a migration on semicolons. The SQL files do not put semicolons inside
// literals, so a textual split is enough and both pg and PGlite can run one
// statement at a time.
export function splitSql(sql: string): string[] {
  return sql
    .split(";")
    .map((part) => part.trim())
    .filter((part) =>
      part.split("\n").some((line) => {
        const trimmed = line.trim();
        return trimmed.length > 0 && !trimmed.startsWith("--");
      }),
    );
}

export async function migrate(db: Db): Promise<void> {
  await db.query("CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY)");
  for (const file of migrationFiles()) {
    const name = basename(file);
    const done = await db.query<{ name: string }>("SELECT name FROM schema_migrations WHERE name = $1", [name]);
    if (done.rows.length > 0) continue;
    const sql = readFileSync(file, "utf8");
    for (const statement of splitSql(sql)) {
      await db.query(statement);
    }
    await db.query("INSERT INTO schema_migrations (name) VALUES ($1)", [name]);
  }
}
