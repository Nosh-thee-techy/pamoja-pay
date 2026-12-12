import { buildApp } from "./app.js";
import { loadConfig } from "./config/env.js";
import { createPgDb } from "./db/pg.js";

const config = loadConfig(process.env);
if (!config.DATABASE_URL) {
  throw new Error("DATABASE_URL is required to start the server");
}

const db = createPgDb(config.DATABASE_URL);
const app = buildApp({ db });

await app.listen({ port: config.PORT, host: "0.0.0.0" });
