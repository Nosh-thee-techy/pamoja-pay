import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, test } from "vitest";
import { issueJwt } from "../src/auth/jwt.js";
import { buildApp } from "../src/app.js";
import { migrate } from "../src/db/migrate.js";
import { createTestDb } from "./db.js";

const db = await createTestDb();
const now = new Date("2026-06-15T12:00:00.000Z");
const secret = "test-jwt";
const app = buildApp({
  db,
  logger: false,
  runtime: { now: () => now, jwtSecret: secret, feeBps: 50, clock: "demo" },
});

beforeAll(async () => {
  await migrate(db);
  await app.ready();
});

afterAll(async () => {
  await app.close();
  await db.close();
});

async function user(name: string) {
  const id = randomUUID();
  const address = `addr_test1${id.replaceAll("-", "")}`;
  await db.query(
    `INSERT INTO users (id, address, key_hash, display_name, role) VALUES ($1, $2, $3, $4, 'earner')`,
    [id, address, `key-${id}`, name],
  );
  const token = issueJwt({ sub: id, address }, secret, now);
  return { id, address, cookie: `mshahara_session=${token}` };
}

const plan = { needs_bps: 5000, wants_bps: 3000, savings_bps: 2000, rent_day: 5 };

test("a user can save a plan and cannot read someone else's", async () => {
  const amina = await user("Amina");
  const bola = await user("Bola");
  const saved = await app.inject({
    method: "PUT",
    url: "/plan",
    headers: { cookie: amina.cookie },
    payload: plan,
  });
  expect(saved.statusCode).toBe(200);
  expect(saved.json()).toMatchObject(plan);
  const other = await app.inject({ method: "GET", url: "/plan", headers: { cookie: bola.cookie } });
  expect(other.statusCode).toBe(404);
});

test("percentages that do not total 10000 are rejected", async () => {
  const amina = await user("Amina Two");
  const response = await app.inject({
    method: "PUT",
    url: "/plan",
    headers: { cookie: amina.cookie },
    payload: { ...plan, savings_bps: 1000 },
  });
  expect(response.statusCode).toBe(400);
});

test("a public link shows the name and split only", async () => {
  const amina = await user("Amina Link");
  await db.query("UPDATE users SET phone = $2 WHERE id = $1", [amina.id, "+254700000000"]);
  await app.inject({ method: "PUT", url: "/plan", headers: { cookie: amina.cookie }, payload: plan });
  const created = await app.inject({
    method: "POST",
    url: "/links",
    headers: { cookie: amina.cookie },
    payload: { label: "June rent" },
  });
  expect(created.statusCode).toBe(200);
  const slug = created.json().slug as string;
  const pub = await app.inject({ method: "GET", url: `/links/${slug}` });
  expect(pub.statusCode).toBe(200);
  expect(pub.json()).toEqual({
    payee_name: "Amina Link",
    label: "June rent",
    amount: null,
    needs_bps: 5000,
    wants_bps: 3000,
    savings_bps: 2000,
  });
  expect(pub.body).not.toContain("+254");
  expect(pub.body).not.toContain(amina.address);
});

test("the quote for 1000 base units matches the spec and the demo clock", async () => {
  const amina = await user("Amina Quote");
  await app.inject({ method: "PUT", url: "/plan", headers: { cookie: amina.cookie }, payload: plan });
  const created = await app.inject({
    method: "POST",
    url: "/links",
    headers: { cookie: amina.cookie },
    payload: {},
  });
  const slug = created.json().slug as string;
  const quote = await app.inject({ method: "GET", url: `/links/${slug}/quote?amount=1000` });
  expect(quote.statusCode).toBe(200);
  expect(quote.json()).toMatchObject({
    amount: "1000",
    fee: "5",
    payer_total: "1005",
    needs: "500",
    wants: "300",
    savings: "200",
    unlocks: {
      needs: "2026-06-15T12:06:00.000Z",
      wants: "2026-06-15T12:10:00.000Z",
      savings: "2026-06-15T12:30:00.000Z",
    },
  });
});

test("a locked goal cannot be switched by another user", async () => {
  const amina = await user("Amina Goal");
  const bola = await user("Bola Goal");
  const created = await app.inject({
    method: "POST",
    url: "/goals",
    headers: { cookie: amina.cookie },
    payload: {
      name: "School",
      target_amount: "1000000",
      mode: "locked",
      penalty_address: bola.address,
      penalty_bps: 500,
      is_current: true,
    },
  });
  expect(created.statusCode).toBe(200);
  const stolen = await app.inject({
    method: "PUT",
    url: `/goals/${created.json().id}/current`,
    headers: { cookie: bola.cookie },
  });
  expect(stolen.statusCode).toBe(404);
});
