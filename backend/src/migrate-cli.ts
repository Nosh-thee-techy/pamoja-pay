import { loadConfig } from "./config/env.js";
import { createPgDb } from "./db/pg.js";
import { migrate } from "./db/migrate.js";

const config = loadConfig(process.env);
if (!config.DATABASE_URL) {
  throw new Error("DATABASE_URL is required to migrate");
}

const db = createPgDb(config.DATABASE_URL);
await migrate(db);
await db.close();
