import { PGlite } from "@electric-sql/pglite";
import type { Db } from "../src/db/index.js";

// In-process Postgres. The app code only sees the Db interface, so these tests
// exercise the same query path the server will, without a database to install.
export async function createTestDb(): Promise<Db & { close(): Promise<void> }> {
  const client = new PGlite();
  return {
    async query<T extends Record<string, unknown>>(text: string, params: unknown[] = []) {
      const result = await client.query<T>(text, params);
      return { rows: result.rows };
    },
    async close() {
      await client.close();
    },
  };
}
