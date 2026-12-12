import type { FastifyInstance } from "fastify";
import type { Db } from "../db/index.js";

// Liveness plus a real round-trip through the Db interface. If the database
// cannot answer, the process is not healthy, and the error handler turns that
// into the shared error shape without printing the connection string.
export function registerHealth(app: FastifyInstance, db: Db) {
  app.get("/health", async () => {
    await db.query("SELECT 1 AS ok");
    return { status: "ok" };
  });
}
