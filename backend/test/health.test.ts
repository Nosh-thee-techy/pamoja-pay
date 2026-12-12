import { Writable } from "node:stream";
import { afterAll, beforeAll, expect, test } from "vitest";
import { buildApp } from "../src/app.js";
import { loadConfig } from "../src/config/env.js";
import { migrate } from "../src/db/migrate.js";
import { requestLoggerOptions } from "../src/logger.js";
import { createTestDb } from "./db.js";

const db = await createTestDb();
const lines: string[] = [];
const stream = new Writable({
  write(chunk, _encoding, callback) {
    lines.push(chunk.toString());
    callback();
  },
});
const app = buildApp({
  db,
  logger: requestLoggerOptions(stream),
});

beforeAll(async () => {
  await migrate(db);
  await app.ready();
});

afterAll(async () => {
  await app.close();
  await db.close();
});

test("GET /health reports ok when the database answers", async () => {
  const response = await app.inject({ method: "GET", url: "/health" });
  expect(response.statusCode).toBe(200);
  expect(response.json()).toEqual({ status: "ok" });
});

test("unknown routes use the single error shape", async () => {
  const response = await app.inject({ method: "GET", url: "/missing" });
  expect(response.statusCode).toBe(404);
  expect(response.json()).toEqual({
    error: { code: "not_found", message: "Not found" },
  });
});

test("a database failure is an internal error and does not echo the driver message", async () => {
  const broken = buildApp({
    db: {
      async query() {
        throw new Error("connection string postgres://user:secret@localhost/mshahara");
      },
    },
    logger: requestLoggerOptions(stream),
  });
  const response = await broken.inject({ method: "GET", url: "/health" });
  expect(response.statusCode).toBe(500);
  expect(response.json()).toEqual({
    error: { code: "internal", message: "Internal error" },
  });
  expect(response.body).not.toContain("postgres://");
  await broken.close();
});

test("request logs omit bodies and tokens", async () => {
  lines.length = 0;
  const secret = "super-secret-token";
  const phrase = "abandon abandon abandon abandon abandon abandon";
  await app.inject({
    method: "POST",
    url: "/health",
    headers: {
      authorization: `Bearer ${secret}`,
      "content-type": "application/json",
    },
    payload: { mnemonic: phrase, token: secret },
  });
  const logged = lines.join("\n");
  expect(logged).not.toContain(secret);
  expect(logged).not.toContain(phrase);
  expect(logged).not.toContain("abandon");
  expect(logged).toContain("/health");
});

test("config accepts an empty secret file and does not grow a mnemonic field", () => {
  const config = loadConfig({ PORT: "", WEB_ORIGIN: "http://localhost:5173" });
  expect(config.PORT).toBe(3000);
  expect(config.WEB_ORIGIN).toBe("http://localhost:5173");
  expect(config.DATABASE_URL).toBeUndefined();
  expect("MNEMONIC" in config).toBe(false);
});
