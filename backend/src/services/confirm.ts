import { randomUUID } from "node:crypto";
import type { Db } from "../db/index.js";
import { asBigint, asDate, HttpError } from "../http.js";
import type { BucketKind, BucketStatus, PaymentStatus } from "../types/rows.js";
import { unlockDates } from "./clock.js";
import type { ChainBucket, ChainPayment, Runtime } from "./runtime.js";
import { splitAmount } from "./split.js";

type PaymentRow = {
  tx_hash: string;
  payee_id: string;
  payer_address: string;
  payer_name: string | null;
  amount: string | number | bigint;
  fee: string | number | bigint;
  status: PaymentStatus;
  source: string;
  slug: string | null;
  created_at: Date | string;
};

export async function submitPayment(
  db: Db,
  runtime: Runtime,
  input: { txHash: string; slug: string; payerName: string | null },
) {
  const existing = await getPayment(db, input.txHash);
  if (existing) return confirmPayment(db, runtime, input.txHash);

  const link = await linkForSlug(db, input.slug);
  if (!link) throw new HttpError(404, "Pay link not found");
  const observed = await runtime.chain.readPayment(input.txHash);
  // No row until the chain has an amount. Inventing one would trust the client.
  if (!observed) throw new HttpError(409, "Transaction is not visible on preprod yet");
  const mismatched = link.amount !== null && observed.amount !== BigInt(link.amount);
  await insertPayment(db, runtime, {
    txHash: input.txHash,
    slug: input.slug,
    payerName: input.payerName,
    payerAddress: observed.payerAddress,
    payeeId: link.user_id,
    amount: observed.amount,
    fee: 0n,
    status: mismatched ? "failed" : "pending",
  });
  if (mismatched) return getPayment(db, input.txHash);
  return confirmPayment(db, runtime, input.txHash);
}

export async function confirmPayment(db: Db, runtime: Runtime, txHash: string) {
  const payment = await getPayment(db, txHash);
  if (!payment) return null;
  if (payment.status !== "pending") return payment;
  if (payment.source === "mpesa_sim") return payment;

  const observed = await runtime.chain.readPayment(txHash);
  if (!observed) return payment;

  const context = await payeeContext(db, payment.payee_id, payment.slug);
  if (!context) {
    await setStatus(db, txHash, "failed", payment.amount, payment.fee);
    return getPayment(db, txHash);
  }
  const expected = splitAmount({
    amount: observed.amount,
    needsBps: context.needs_bps,
    wantsBps: context.wants_bps,
    savingsBps: context.savings_bps,
    feeBps: runtime.feeBps,
  });
  const fixedOk = context.link_amount === null || observed.amount === BigInt(context.link_amount);
  const matches =
    fixedOk &&
    observed.payeeAddress === context.address &&
    observed.receiptToPayee &&
    bucketAmount(observed.buckets, "fee") === expected.fee &&
    bucketAmount(observed.buckets, "needs") === expected.needs &&
    bucketAmount(observed.buckets, "wants") === expected.wants &&
    bucketAmount(observed.buckets, "savings") === expected.savings;
  if (!matches) {
    await setStatus(db, txHash, "failed", observed.amount, expected.fee);
    return getPayment(db, txHash);
  }
  await setStatus(db, txHash, "confirmed", observed.amount, expected.fee);
  const dates = unlockDates(
    runtime.now(),
    runtime.clock,
    context.rent_day,
    context.goal_unlock ? asDate(context.goal_unlock) : null,
  );
  await insertBuckets(db, txHash, observed.buckets, dates, context.goal_id);
  return getPayment(db, txHash);
}

function bucketAmount(buckets: ChainBucket[], kind: ChainBucket["kind"]): bigint | null {
  const found = buckets.filter((bucket) => bucket.kind === kind);
  // Two outputs of one kind can each look like the real bucket.
  if (found.length > 1) return null;
  if (found.length === 0) return 0n;
  return found[0]!.amount;
}

async function insertBuckets(
  db: Db,
  txHash: string,
  buckets: ChainBucket[],
  dates: { needs: Date; wants: Date; savings: Date | null },
  goalId: string | null,
) {
  const already = await db.query("SELECT id FROM buckets WHERE payment_id = $1", [txHash]);
  if (already.rows.length > 0) return;
  for (const bucket of buckets) {
    if (bucket.kind === "fee" || bucket.amount <= 0n) continue;
    const unlock =
      bucket.kind === "needs" ? dates.needs : bucket.kind === "wants" ? dates.wants : dates.savings;
    await db.query(
      `INSERT INTO buckets
        (id, payment_id, kind, tx_hash, output_index, amount, unlock_at, goal_id, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'locked')`,
      [
        randomUUID(),
        txHash,
        bucket.kind,
        txHash,
        bucket.outputIndex,
        bucket.amount.toString(),
        unlock ? unlock.toISOString() : null,
        bucket.kind === "savings" ? goalId : null,
      ],
    );
  }
}

async function insertPayment(
  db: Db,
  runtime: Runtime,
  input: {
    txHash: string;
    slug: string;
    payerName: string | null;
    payerAddress: string;
    payeeId: string;
    amount: bigint;
    fee: bigint;
    status: PaymentStatus;
  },
) {
  await db.query(
    `INSERT INTO payments
      (tx_hash, payee_id, payer_address, payer_name, amount, fee, status, source, slug, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, 'link', $8, $9)`,
    [
      input.txHash,
      input.payeeId,
      input.payerAddress,
      input.payerName,
      input.amount.toString(),
      input.fee.toString(),
      input.status,
      input.slug,
      runtime.now().toISOString(),
    ],
  );
}

async function setStatus(
  db: Db,
  txHash: string,
  status: PaymentStatus,
  amount: bigint | string | number,
  fee: bigint | string | number,
) {
  await db.query("UPDATE payments SET status = $2, amount = $3, fee = $4 WHERE tx_hash = $1", [
    txHash,
    status,
    asBigint(amount).toString(),
    asBigint(fee).toString(),
  ]);
}

async function getPayment(db: Db, txHash: string): Promise<PaymentRow | null> {
  const result = await db.query<PaymentRow>(
    `SELECT tx_hash, payee_id, payer_address, payer_name, amount, fee, status, source, slug, created_at
     FROM payments WHERE tx_hash = $1`,
    [txHash],
  );
  return result.rows[0] ?? null;
}

async function linkForSlug(db: Db, slug: string) {
  const result = await db.query<{ user_id: string; amount: string | number | bigint | null }>(
    "SELECT user_id, amount FROM pay_links WHERE slug = $1",
    [slug],
  );
  return result.rows[0] ?? null;
}

async function payeeContext(db: Db, userId: string, slug: string | null) {
  const result = await db.query<{
    address: string;
    needs_bps: number;
    wants_bps: number;
    savings_bps: number;
    rent_day: number;
    goal_id: string | null;
    goal_unlock: Date | string | null;
    link_amount: string | number | bigint | null;
  }>(
    `SELECT u.address, p.needs_bps, p.wants_bps, p.savings_bps, p.rent_day,
            g.id AS goal_id, g.unlock_at AS goal_unlock, l.amount AS link_amount
     FROM users u
     JOIN plans p ON p.user_id = u.id
     LEFT JOIN goals g ON g.user_id = u.id AND g.is_current
     LEFT JOIN pay_links l ON l.slug = $2
     WHERE u.id = $1`,
    [userId, slug],
  );
  return result.rows[0] ?? null;
}

export function paymentJson(row: PaymentRow) {
  return {
    tx_hash: row.tx_hash,
    payee_id: row.payee_id,
    payer_address: row.payer_address,
    payer_name: row.payer_name,
    amount: asBigint(row.amount).toString(),
    fee: asBigint(row.fee).toString(),
    status: row.status,
    source: row.source,
    slug: row.slug,
    created_at: asDate(row.created_at).toISOString(),
  };
}

export type { PaymentRow, BucketKind, BucketStatus };
