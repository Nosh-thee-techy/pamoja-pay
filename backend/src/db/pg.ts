import pg from "pg";
import type { Db } from "./index.js";

// Production adapter. The connection string comes from DATABASE_URL and is
// never logged.
export function createPgDb(databaseUrl: string): Db & { close(): Promise<void> } {
  const pool = new pg.Pool({ connectionString: databaseUrl });
  return {
    async query<T extends Record<string, unknown>>(text: string, params: unknown[] = []) {
      const result = await pool.query<T>(text, params);
      return { rows: result.rows };
    },
    async close() {
      await pool.end();
    },
  };
}
