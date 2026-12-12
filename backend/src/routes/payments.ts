import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { requireUser } from "../auth/session.js";
import type { Db } from "../db/index.js";
import { asBigint, asDate, HttpError, money, parseBody } from "../http.js";
import { nairobiMonth } from "../services/clock.js";
import { paymentJson, submitPayment } from "../services/confirm.js";
import type { Runtime } from "../services/runtime.js";
import type { BucketStatus } from "../types/rows.js";

const postBody = z
  .object({
    tx_hash: z.string().regex(/^[0-9a-f]{64}$/),
    slug: z.string().min(1).max(80),
    payer_name: z.string().min(1).max(80).nullable().optional(),
  })
  .strict();

type BucketRow = {
  id: string;
  kind: "needs" | "wants" | "savings";
  amount: string | number | bigint;
  unlock_at: Date | string | null;
  goal_id: string | null;
  status: BucketStatus;
  mode: "flexible" | "locked" | null;
  target_amount: string | number | bigint | null;
  goal_name: string | null;
  goal_current: boolean | null;
};

export function registerPayments(app: FastifyInstance, db: Db, runtime: Runtime) {
  const guard = requireUser(db, runtime);

  // The payer may not have an account. The amount is read from the chain.
  app.post("/payments", async (request) => {
    const body = parseBody(postBody, request.body);
    const payment = await submitPayment(db, runtime, {
      txHash: body.tx_hash,
      slug: body.slug,
      payerName: body.payer_name ?? null,
    });
    if (!payment) throw new HttpError(500, "Could not store the payment");
    return paymentJson(payment);
  });

  app.get("/dashboard", { preHandler: guard }, async (request) => {
    const rows = await db.query<BucketRow>(
      `SELECT b.id, b.kind, b.amount, b.unlock_at, b.goal_id, b.status,
              g.mode, g.target_amount, g.name AS goal_name, g.is_current AS goal_current
       FROM buckets b
       JOIN payments p ON p.tx_hash = b.payment_id
       LEFT JOIN goals g ON g.id = b.goal_id
       WHERE p.payee_id = $1 AND p.status = 'confirmed'`,
      [request.user!.id],
    );
    const now = runtime.now();
    let available = 0n;
    let locked = 0n;
    let next: Date | null = null;
    let saved = 0n;
    let target: bigint | null = null;
    let goalName: string | null = null;
    for (const row of rows.rows) {
      const amount = asBigint(row.amount);
      const unlock = row.unlock_at ? asDate(row.unlock_at) : null;
      const spendable = row.status !== "withdrawn" && canTake(row, unlock, now);
      if (row.status === "withdrawn") continue;
      if (spendable) available += amount;
      else locked += amount;
      if (unlock && unlock.getTime() > now.getTime()) {
        if (!next || unlock.getTime() < next.getTime()) next = unlock;
      }
      if (row.goal_current && row.kind === "savings") {
        saved += amount;
        target = row.target_amount === null ? null : asBigint(row.target_amount);
        goalName = row.goal_name;
      }
    }
    return {
      available_now: money(available),
      locked: money(locked),
      next_unlock: next ? next.toISOString() : null,
      goal: target === null ? null : { name: goalName, saved: money(saved), target: money(target) },
    };
  });

  app.post("/buckets/:id/sync", { preHandler: guard }, async (request) => {
    const id = (request.params as { id: string }).id;
    const owned = await db.query<{
      id: string;
      tx_hash: string;
      output_index: number;
      status: BucketStatus;
    }>(
      `SELECT b.id, b.tx_hash, b.output_index, b.status
       FROM buckets b
       JOIN payments p ON p.tx_hash = b.payment_id
       WHERE b.id = $1 AND p.payee_id = $2`,
      [id, request.user!.id],
    );
    const bucket = owned.rows[0];
    if (!bucket) throw new HttpError(404, "Bucket not found");
    const status = await runtime.chain.readBucketStatus(bucket.tx_hash, bucket.output_index);
    if (status && status !== bucket.status) {
      await db.query("UPDATE buckets SET status = $2 WHERE id = $1", [id, status]);
      bucket.status = status;
    }
    return { id: bucket.id, status: bucket.status };
  });

  app.get("/history", { preHandler: guard }, async (request) => {
    const payments = await history(db, request.user!.id);
    return historyBody(payments);
  });

  app.get("/history/export.csv", { preHandler: guard }, async (request, reply) => {
    const payments = await history(db, request.user!.id);
    const body = historyBody(payments);
    const lines = [
      csvCell("Mshahara payment history"),
      csvCell("This does not show all income and is not a credit score."),
      ["date", "payer", "amount", "tx_hash"].join(","),
      ...body.payments.map((payment) =>
        [csvCell(payment.date), csvCell(payment.payer), csvCell(payment.amount), csvCell(payment.tx_hash)].join(","),
      ),
      "",
      ["month", "total", "distinct_payers"].join(","),
      ...body.months.map((month) =>
        [csvCell(month.month), csvCell(month.total), csvCell(String(month.payers))].join(","),
      ),
    ];
    reply.header("content-type", "text/csv; charset=utf-8");
    return lines.join("\n");
  });
}

function canTake(row: BucketRow, unlock: Date | null, now: Date): boolean {
  if (row.kind === "savings" && row.mode === "flexible") return true;
  if (!unlock) return false;
  return unlock.getTime() <= now.getTime();
}

type HistoryPayment = {
  created_at: Date | string;
  payer_name: string | null;
  payer_address: string;
  amount: string | number | bigint;
  tx_hash: string;
};

async function history(db: Db, userId: string): Promise<HistoryPayment[]> {
  const result = await db.query<HistoryPayment>(
    `SELECT created_at, payer_name, payer_address, amount, tx_hash
     FROM payments
     WHERE payee_id = $1 AND status = 'confirmed'
     ORDER BY created_at`,
    [userId],
  );
  return result.rows;
}

function historyBody(rows: HistoryPayment[]) {
  const payments = rows.map((row) => ({
    date: asDate(row.created_at).toISOString(),
    payer: row.payer_name ?? row.payer_address,
    amount: asBigint(row.amount).toString(),
    tx_hash: row.tx_hash,
  }));
  const months = new Map<string, { total: bigint; payers: Set<string> }>();
  for (const row of rows) {
    const month = nairobiMonth(asDate(row.created_at));
    const entry = months.get(month) ?? { total: 0n, payers: new Set<string>() };
    entry.total += asBigint(row.amount);
    entry.payers.add(row.payer_address);
    months.set(month, entry);
  }
  const distinct = new Set(rows.map((row) => row.payer_address));
  return {
    title: "Mshahara payment history",
    notice: "This does not show all income and is not a credit score.",
    payments,
    months: [...months.entries()].map(([month, entry]) => ({
      month,
      total: entry.total.toString(),
      payers: entry.payers.size,
    })),
    distinct_payers: distinct.size,
  };
}

// A cell that starts with = + - or @ is a formula in a spreadsheet.
export function csvCell(value: string): string {
  let safe = value;
  if (/^[=+\-@]/.test(safe)) safe = `'${safe}`;
  if (/[",\n\r]/.test(safe)) return `"${safe.replaceAll('"', '""')}"`;
  return safe;
}
