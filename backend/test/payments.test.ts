import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, test } from "vitest";
import { issueJwt } from "../src/auth/jwt.js";
import { buildApp } from "../src/app.js";
import { migrate } from "../src/db/migrate.js";
import { csvCell } from "../src/routes/payments.js";
import type { ChainPayment } from "../src/services/runtime.js";
import { splitAmount } from "../src/services/split.js";
import { createTestDb } from "./db.js";

const db = await createTestDb();
const now = new Date("2026-06-15T12:00:00.000Z");
const secret = "test-jwt";
const chain = new Map<string, ChainPayment>();
const app = buildApp({
  db,
  logger: false,
  runtime: {
    now: () => now,
    jwtSecret: secret,
    feeBps: 50,
    clock: "demo",
    chain: {
      async readPayment(txHash) {
        return chain.get(txHash) ?? null;
      },
      async readBucketStatus() {
        return "withdrawn";
      },
    },
  },
});

beforeAll(async () => {
  await migrate(db);
  await app.ready();
});

afterAll(async () => {
  await app.close();
  await db.close();
});

async function payee() {
  const id = randomUUID();
  const address = `addr_test1${id.replaceAll("-", "")}`;
  await db.query(
    `INSERT INTO users (id, address, key_hash, display_name, role) VALUES ($1, $2, $3, 'Payee', 'earner')`,
    [id, address, `key-${id}`],
  );
  await db.query(
    `INSERT INTO plans (user_id, needs_bps, wants_bps, savings_bps, rent_day) VALUES ($1, 5000, 3000, 2000, 5)`,
    [id],
  );
  const slug = `slug-${id.slice(0, 8)}`;
  await db.query("INSERT INTO pay_links (slug, user_id, label) VALUES ($1, $2, 'rent')", [slug, id]);
  const token = issueJwt({ sub: id, address }, secret, now);
  return { id, address, slug, cookie: `mshahara_session=${token}` };
}

function observed(address: string, amount: bigint, tweakNeeds = 0n): ChainPayment {
  const split = splitAmount({
    amount,
    needsBps: 5000,
    wantsBps: 3000,
    savingsBps: 2000,
    feeBps: 50,
  });
  return {
    payeeAddress: address,
    payerAddress: "addr_test1payer",
    amount,
    receiptToPayee: true,
    buckets: [
      { kind: "fee", amount: split.fee, outputIndex: 0 },
      { kind: "needs", amount: split.needs + tweakNeeds, outputIndex: 1 },
      { kind: "wants", amount: split.wants, outputIndex: 2 },
      { kind: "savings", amount: split.savings, outputIndex: 3 },
    ],
  };
}

test("a matching transaction is confirmed from the chain, not the client", async () => {
  const user = await payee();
  const tx = "ab".repeat(32);
  chain.set(tx, observed(user.address, 1000n));
  const response = await app.inject({
    method: "POST",
    url: "/payments",
    payload: { tx_hash: tx, slug: user.slug, payer_name: "Juma" },
  });
  expect(response.statusCode).toBe(200);
  expect(response.json()).toMatchObject({ status: "confirmed", amount: "1000", fee: "5" });
  const again = await app.inject({
    method: "POST",
    url: "/payments",
    payload: { tx_hash: tx, slug: user.slug, payer_name: "Juma" },
  });
  expect(again.json().status).toBe("confirmed");
  const buckets = await db.query("SELECT id FROM buckets WHERE payment_id = $1", [tx]);
  expect(buckets.rows).toHaveLength(3);
});

test("a tampered needs output is rejected and creates no buckets", async () => {
  const user = await payee();
  const tx = "cd".repeat(32);
  chain.set(tx, observed(user.address, 1000n, 1n));
  const response = await app.inject({
    method: "POST",
    url: "/payments",
    payload: { tx_hash: tx, slug: user.slug, payer_name: "Juma" },
  });
  expect(response.json()).toMatchObject({ status: "failed" });
  const buckets = await db.query("SELECT id FROM buckets WHERE payment_id = $1", [tx]);
  expect(buckets.rows).toEqual([]);
});

test("history csv escapes formula cells and states what it is not", async () => {
  const user = await payee();
  const tx = "ef".repeat(32);
  chain.set(tx, observed(user.address, 1000n));
  await app.inject({
    method: "POST",
    url: "/payments",
    payload: { tx_hash: tx, slug: user.slug, payer_name: "=cmd" },
  });
  const csv = await app.inject({
    method: "GET",
    url: "/history/export.csv",
    headers: { cookie: user.cookie },
  });
  expect(csv.statusCode).toBe(200);
  expect(csv.body.startsWith("Mshahara payment history")).toBe(true);
  expect(csv.body).toContain("is not a credit score");
  expect(csv.body).toContain("'=cmd");
  expect(csv.body).not.toContain("\n=cmd");
});

test("csv cells that start with a formula character are prefixed", () => {
  expect(csvCell("=1+1")).toBe("'=1+1");
  expect(csvCell("+1")).toBe("'+1");
  expect(csvCell("-1")).toBe("'-1");
  expect(csvCell("@sum")).toBe("'@sum");
});
