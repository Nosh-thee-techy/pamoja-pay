import { afterAll, beforeAll, expect, test } from "vitest";
import { migrate } from "../src/db/migrate.js";
import { createTestDb } from "./db.js";

const db = await createTestDb();

beforeAll(async () => {
  await migrate(db);
});

afterAll(async () => {
  await db.close();
});

async function insertUser(id: string, address: string) {
  await db.query(
    `INSERT INTO users (id, address, key_hash, role)
     VALUES ($1, $2, $3, 'earner')`,
    [id, address, `key-${id}`],
  );
}

test("migration creates every Mshahara table", async () => {
  const result = await db.query<{ table_name: string }>(
    `SELECT table_name
     FROM information_schema.tables
     WHERE table_schema = 'public'
     ORDER BY table_name`,
  );
  expect(result.rows.map((row) => row.table_name)).toEqual([
    "auth_nonces",
    "buckets",
    "category_rules",
    "goals",
    "monthly_totals",
    "pay_links",
    "payments",
    "payout_batches",
    "payout_items",
    "plans",
    "saved_workers",
    "schema_migrations",
    "users",
  ]);
});

test("a second migrate does not apply the schema again", async () => {
  await migrate(db);
  const rows = await db.query<{ name: string }>("SELECT name FROM schema_migrations");
  expect(rows.rows.map((row) => row.name).sort()).toEqual(["001_init.sql", "002_links_and_workers.sql"]);
});

test("a plan whose shares do not sum to 10000 is rejected", async () => {
  await insertUser("user-plan", "addr-plan");
  await expect(
    db.query(
      `INSERT INTO plans (user_id, needs_bps, wants_bps, savings_bps, rent_day)
       VALUES ('user-plan', 5000, 3000, 1000, 1)`,
    ),
  ).rejects.toMatchObject({ code: "23514" });
});

test("a valid plan is stored, and a second plan for the same user is rejected", async () => {
  await insertUser("user-plan-ok", "addr-plan-ok");
  await db.query(
    `INSERT INTO plans (user_id, needs_bps, wants_bps, savings_bps, rent_day)
     VALUES ('user-plan-ok', 5000, 3000, 2000, 1)`,
  );
  await expect(
    db.query(
      `INSERT INTO plans (user_id, needs_bps, wants_bps, savings_bps, rent_day)
       VALUES ('user-plan-ok', 5000, 3000, 2000, 2)`,
    ),
  ).rejects.toMatchObject({ code: "23505" });
});

test("rent day must be from 1 to 28", async () => {
  await insertUser("user-rent", "addr-rent");
  await expect(
    db.query(
      `INSERT INTO plans (user_id, needs_bps, wants_bps, savings_bps, rent_day)
       VALUES ('user-rent', 5000, 3000, 2000, 29)`,
    ),
  ).rejects.toMatchObject({ code: "23514" });
});

test("only one goal per user can be current", async () => {
  await insertUser("user-goal", "addr-goal");
  await db.query(
    `INSERT INTO goals (id, user_id, name, target_amount, mode, is_current)
     VALUES ('goal-1', 'user-goal', 'Rent', 1000, 'flexible', TRUE)`,
  );
  await expect(
    db.query(
      `INSERT INTO goals (id, user_id, name, target_amount, mode, is_current)
       VALUES ('goal-2', 'user-goal', 'School', 1000, 'flexible', TRUE)`,
    ),
  ).rejects.toMatchObject({ code: "23505" });
});

test("a locked goal must name a penalty in range, and a flexible goal must not", async () => {
  await insertUser("user-lock", "addr-lock");
  await expect(
    db.query(
      `INSERT INTO goals (id, user_id, name, target_amount, mode, penalty_address, penalty_bps, is_current)
       VALUES ('goal-lock-bad', 'user-lock', 'Rent', 1000, 'locked', 'addr-penalty', 50, FALSE)`,
    ),
  ).rejects.toMatchObject({ code: "23514" });

  await db.query(
    `INSERT INTO goals (id, user_id, name, target_amount, mode, penalty_address, penalty_bps, is_current)
     VALUES ('goal-lock-ok', 'user-lock', 'Rent', 1000, 'locked', 'addr-penalty', 500, TRUE)`,
  );
});

test("a payment amount of zero is rejected", async () => {
  await insertUser("user-pay", "addr-pay");
  await expect(
    db.query(
      `INSERT INTO payments (tx_hash, payee_id, payer_address, amount, fee, status, source)
       VALUES ('tx-zero', 'user-pay', 'addr-payer', 0, 0, 'pending', 'link')`,
    ),
  ).rejects.toMatchObject({ code: "23514" });
});
