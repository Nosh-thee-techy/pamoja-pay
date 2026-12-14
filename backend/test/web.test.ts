import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, test } from "vitest";
import { buildApp } from "../src/app.js";
import { migrate } from "../src/db/migrate.js";
import { createTestDb } from "./db.js";

// A stand-in for the built web app. /goals is both a screen and an API route,
// which is the collision this file is about.
const folder = mkdtempSync(join(tmpdir(), "mshahara-web-"));
const dist = join(folder, "dist");
mkdirSync(join(dist, "assets"), { recursive: true });
writeFileSync(join(dist, "index.html"), "<!doctype html><title>Mshahara</title>");
writeFileSync(join(dist, "assets", "app.js"), "console.log('app');");
writeFileSync(join(folder, "outside.txt"), "not part of the build");

const db = await createTestDb();
const app = buildApp({ db, logger: false, webDist: dist });
const bare = buildApp({ db, logger: false, webDist: join(folder, "no-build") });
const browser = { accept: "text/html,application/xhtml+xml,*/*;q=0.8" };

beforeAll(async () => {
  await migrate(db);
  await app.ready();
  await bare.ready();
});

afterAll(async () => {
  await app.close();
  await bare.close();
  await db.close();
  rmSync(folder, { recursive: true, force: true });
});

test("a browser opening the site gets the web app", async () => {
  const response = await app.inject({ method: "GET", url: "/", headers: browser });
  expect(response.statusCode).toBe(200);
  expect(response.headers["content-type"]).toContain("text/html");
  expect(response.body).toContain("Mshahara");
});

test("refreshing a screen whose path is also an API route shows the screen", async () => {
  for (const url of ["/goals", "/insights", "/history", "/home"]) {
    const response = await app.inject({ method: "GET", url, headers: browser });
    expect(response.statusCode, url).toBe(200);
    expect(response.body, url).toContain("Mshahara");
  }
});

test("the same route under /api is the API, even from a browser", async () => {
  const response = await app.inject({ method: "GET", url: "/api/goals", headers: browser });
  expect(response.statusCode).toBe(401);
  expect(response.json().error.code).toBe("unauthorized");
  const health = await app.inject({ method: "GET", url: "/api/health", headers: browser });
  expect(health.json()).toEqual({ status: "ok" });
});

test("a client that asks for JSON still reaches the API at the root path", async () => {
  const response = await app.inject({
    method: "GET",
    url: "/goals",
    headers: { accept: "application/json" },
  });
  expect(response.statusCode).toBe(401);
  const health = await app.inject({ method: "GET", url: "/health", headers: browser });
  expect(health.json()).toEqual({ status: "ok" });
});

test("built files are served, and a path outside the build is not", async () => {
  const script = await app.inject({ method: "GET", url: "/assets/app.js" });
  expect(script.statusCode).toBe(200);
  expect(script.headers["content-type"]).toContain("javascript");
  for (const url of ["/../outside.txt", "/assets/../../outside.txt", "/..%2foutside.txt"]) {
    const response = await app.inject({ method: "GET", url });
    expect(response.body, url).not.toContain("not part of the build");
  }
});

test("an unknown API path is a JSON 404, not a screen", async () => {
  const response = await app.inject({ method: "GET", url: "/api/missing", headers: browser });
  expect(response.statusCode).toBe(404);
  expect(response.json().error.code).toBe("not_found");
});

test("with no build, the server is only the API", async () => {
  const response = await bare.inject({ method: "GET", url: "/", headers: browser });
  expect(response.statusCode).toBe(404);
  expect(response.json().error.code).toBe("not_found");
});
