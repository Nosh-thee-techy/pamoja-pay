import { buildApp } from "./app.js";
import { loadConfig } from "./config/env.js";
import { createPgDb } from "./db/pg.js";

const config = loadConfig(process.env);
if (!config.DATABASE_URL) {
  throw new Error("DATABASE_URL is required to start the server");
}
if (!config.JWT_SECRET) {
  throw new Error("JWT_SECRET is required to start the server");
}

const db = createPgDb(config.DATABASE_URL);
const app = buildApp({
  db,
  runtime: {
    jwtSecret: config.JWT_SECRET,
    webOrigin: config.WEB_ORIGIN ?? null,
    feeBps: config.FEE_BPS,
    clock: config.CLOCK,
    simEnabled: config.SIM_ENABLED === "true",
    network: config.CARDANO_NETWORK,
  },
});

await app.listen({ port: config.PORT, host: "0.0.0.0" });
