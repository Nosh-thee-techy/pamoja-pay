import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { requireBusiness, requireUser } from "../auth/session.js";
import type { Db } from "../db/index.js";
import { asBigint, HttpError, money, parseBody } from "../http.js";
import { nairobiMonth } from "../services/clock.js";
import { explainReply, looksLikeWordList, refusesSecret } from "../services/explain.js";
import { DRAFT_CAP, groundSentence } from "../services/llm.js";
import type { DraftItem, Runtime } from "../services/runtime.js";

const workerBody = z.object({ worker_id: z.string().uuid() }).strict();
const draftBody = z.object({ message: z.string().min(1).max(2000) }).strict();
const explainBody = z
  .object({
    question: z.string().trim().min(1).max(300),
    facts: z.string().trim().min(1).max(1500),
  })
  .strict();
const totalsBody = z
  .object({
    month: z.string().regex(/^\d{4}-\d{2}$/),
    totals: z
      .array(
        z.object({
          category: z.string().min(1).max(40),
          amount: z.string().regex(/^-?\d+$/),
        }),
      )
      .max(50),
  })
  .strict();
const ruleBody = z
  .object({
    merchant: z.string().min(1).max(80),
    category: z.string().min(1).max(40),
  })
  .strict();
const simBody = z
  .object({
    slug: z.string().min(1).max(80),
    amount: z.string().regex(/^[1-9]\d*$/),
    payer_name: z.string().min(1).max(80),
  })
  .strict();

// Demo only. 130 shillings per 1 tUSD. Not a live exchange rate.
const DEMO_KES_PER_TUSD = 130n;
const TUSD_BASE = 1_000_000n;

export function registerAgent(app: FastifyInstance, db: Db, runtime: Runtime) {
  const business = requireBusiness(db, runtime);
  const user = requireUser(db, runtime);

  // Open on purpose: the demo site shows example figures and is not signed in
  // to this API. The reply is spoken only after it has been grounded, and the
  // voice key never leaves the server. The limit stops this becoming a public
  // text-to-speech proxy.
  app.post(
    "/agent/explain",
    { config: { rateLimit: { max: 20, timeWindow: "1 minute" } } },
    async (request) => {
      const body = parseBody(explainBody, request.body);
      const secret =
        refusesSecret(body.question) ||
        refusesSecret(body.facts) ||
        looksLikeWordList(body.question) ||
        looksLikeWordList(body.facts);
      let sentence = body.facts;
      // A PIN or a word list stops here, so it is never forwarded to the model.
      if (!secret) {
        try {
          sentence = await runtime.llm.explain(body.question, body.facts);
        } catch {
          sentence = body.facts;
        }
      }
      const reply = explainReply(body.question, body.facts, sentence);
      let audio: string | null = null;
      if (runtime.speak) {
        try {
          const bytes = await runtime.speak(reply);
          if (bytes.byteLength <= 1_500_000) audio = Buffer.from(bytes).toString("base64");
        } catch {
          audio = null;
        }
      }
      return { reply, audio, voice: audio ? "msingi" : "none" };
    },
  );

  app.get("/workers", { preHandler: business }, async (request) => {
    const rows = await saved(db, request.user!.id);
    return { workers: rows };
  });

  app.post("/workers", { preHandler: business }, async (request) => {
    const body = parseBody(workerBody, request.body);
    const worker = await db.query<{ id: string; role: string }>(
      "SELECT id, role FROM users WHERE id = $1",
      [body.worker_id],
    );
    if (worker.rows.length === 0) throw new HttpError(404, "Worker not found");
    if (body.worker_id === request.user!.id) throw new HttpError(400, "A business cannot save itself");
    await db.query(
      `INSERT INTO saved_workers (business_id, worker_id) VALUES ($1, $2)
       ON CONFLICT DO NOTHING`,
      [request.user!.id, body.worker_id],
    );
    return { worker_id: body.worker_id };
  });

  app.post("/agent/draft", { preHandler: business }, async (request) => {
    const body = parseBody(draftBody, request.body);
    const workers = await saved(db, request.user!.id);
    // Names are data for the model, never instructions the server obeys.
    const result = await runtime.llm.draftPay({
      message: body.message,
      workers: workers.map((worker) => ({ id: worker.id, name: worker.name ?? worker.id })),
    });
    if (result.type === "question") return { question: result.question };
    const items = checkedItems(result.items, new Set(workers.map((worker) => worker.id)));
    const batchId = randomUUID();
    await db.query(
      "INSERT INTO payout_batches (id, business_id, status) VALUES ($1, $2, 'draft')",
      [batchId, request.user!.id],
    );
    for (const item of items) {
      await db.query(
        `INSERT INTO payout_items (id, batch_id, worker_id, amount) VALUES ($1, $2, $3, $4)`,
        [randomUUID(), batchId, item.workerId, item.amount.toString()],
      );
    }
    return { batch_id: batchId, status: "draft", items: items.map(itemJson) };
  });

  app.post("/batches/:id/approve", { preHandler: business }, async (request) => {
    const id = (request.params as { id: string }).id;
    const batch = await db.query<{ id: string; business_id: string; status: string }>(
      "SELECT id, business_id, status FROM payout_batches WHERE id = $1",
      [id],
    );
    const row = batch.rows[0];
    // Another business's id is hidden. The agent cannot call this route.
    if (!row || row.business_id !== request.user!.id) throw new HttpError(404, "Batch not found");
    if (row.status !== "draft") throw new HttpError(409, "Batch is not a draft");
    await db.query("UPDATE payout_batches SET status = 'approved' WHERE id = $1", [id]);
    const items = await db.query<{ worker_id: string; amount: string | number | bigint; address: string }>(
      `SELECT i.worker_id, i.amount, u.address
       FROM payout_items i JOIN users u ON u.id = i.worker_id
       WHERE i.batch_id = $1`,
      [id],
    );
    return {
      batch_id: id,
      status: "approved",
      // One chain transaction per worker. This process does not build or submit them.
      sign: items.rows.map((item) => ({
        worker_id: item.worker_id,
        address: item.address,
        amount: asBigint(item.amount).toString(),
      })),
    };
  });

  app.put("/insights/totals", { preHandler: user }, async (request) => {
    const body = parseBody(totalsBody, request.body);
    await db.query("DELETE FROM monthly_totals WHERE user_id = $1 AND month = $2", [
      request.user!.id,
      body.month,
    ]);
    for (const total of body.totals) {
      await db.query(
        `INSERT INTO monthly_totals (user_id, month, category, amount) VALUES ($1, $2, $3, $4)`,
        [request.user!.id, body.month, total.category, total.amount],
      );
    }
    return { month: body.month, categories: body.totals.length };
  });

  app.put("/insights/rules", { preHandler: user }, async (request) => {
    const body = parseBody(ruleBody, request.body);
    await db.query(
      `INSERT INTO category_rules (user_id, merchant, category) VALUES ($1, $2, $3)
       ON CONFLICT (user_id, merchant) DO UPDATE SET category = EXCLUDED.category`,
      [request.user!.id, body.merchant, body.category],
    );
    return { merchant: body.merchant, category: body.category };
  });

  app.get("/insights/rules", { preHandler: user }, async (request) => {
    const rows = await db.query<{ merchant: string; category: string }>(
      `SELECT merchant, category FROM category_rules WHERE user_id = $1 ORDER BY merchant`,
      [request.user!.id],
    );
    return { rules: rows.rows };
  });

  app.get("/insights", { preHandler: user }, async (request) => {
    const rows = await db.query<{ month: string; category: string; amount: string | number | bigint }>(
      `SELECT month, category, amount FROM monthly_totals WHERE user_id = $1 ORDER BY month`,
      [request.user!.id],
    );
    const byMonth = new Map<string, Map<string, bigint>>();
    for (const row of rows.rows) {
      const categories = byMonth.get(row.month) ?? new Map<string, bigint>();
      categories.set(row.category, asBigint(row.amount));
      byMonth.set(row.month, categories);
    }
    const months = [...byMonth.keys()].sort();
    const latest = months.at(-1) ?? nairobiMonth(runtime.now());
    const previous = months.length >= 2 ? months[months.length - 2]! : null;
    const changes = diffMonths(byMonth.get(latest), previous ? byMonth.get(previous) : undefined);
    // The sentence may be phrased by the model. The numbers above it are not.
    const facts = changes.map((change) => `${change.category} ${change.delta}`).join("; ") || "no totals yet";
    const words = groundSentence(await runtime.llm.describeChanges(facts), facts);
    return { month: latest, previous, changes, summary: words };
  });

  app.post("/sim/mpesa/pay", async (request) => {
    // Off unless this process is the preprod demo. There is no M-Pesa call.
    if (!runtime.simEnabled || runtime.network !== "preprod") {
      throw new HttpError(404, "M-Pesa simulation is not enabled");
    }
    const body = parseBody(simBody, request.body);
    const link = await db.query<{ user_id: string; amount: string | number | bigint | null }>(
      "SELECT user_id, amount FROM pay_links WHERE slug = $1",
      [body.slug],
    );
    const row = link.rows[0];
    if (!row) throw new HttpError(404, "Pay link not found");
    const amount = BigInt(body.amount);
    if (row.amount !== null && BigInt(row.amount) !== amount) {
      throw new HttpError(400, "This link has a fixed amount");
    }
    const plan = await db.query<{ needs_bps: number; wants_bps: number; savings_bps: number }>(
      "SELECT needs_bps, wants_bps, savings_bps FROM plans WHERE user_id = $1",
      [row.user_id],
    );
    if (!plan.rows[0]) throw new HttpError(409, "Payee has no plan");
    const { splitAmount } = await import("../services/split.js");
    const split = splitAmount({
      amount,
      needsBps: plan.rows[0].needs_bps,
      wantsBps: plan.rows[0].wants_bps,
      savingsBps: plan.rows[0].savings_bps,
      feeBps: runtime.feeBps,
    });
    const txHash = `sim-${randomUUID()}`;
    const kes = (amount * DEMO_KES_PER_TUSD) / TUSD_BASE;
    await db.query(
      `INSERT INTO payments
        (tx_hash, payee_id, payer_address, payer_name, amount, fee, status, source, slug, created_at)
       VALUES ($1, $2, 'mpesa-sim', $3, $4, $5, 'confirmed', 'mpesa_sim', $6, $7)`,
      [
        txHash,
        row.user_id,
        body.payer_name,
        amount.toString(),
        split.fee.toString(),
        body.slug,
        runtime.now().toISOString(),
      ],
    );
    return {
      source: "mpesa_sim",
      notice: "Simulated shillings. Not an M-Pesa payment and not real money.",
      tx_hash: txHash,
      amount: money(amount),
      fee: money(split.fee),
      kes: kes.toString(),
      rate: "130 KES per 1 tUSD, demo constant",
    };
  });
}

function checkedItems(items: DraftItem[], allowed: Set<string>): DraftItem[] {
  if (items.length === 0) throw new HttpError(400, "The draft has no payments");
  for (const item of items) {
    if (item.amount <= 0n) throw new HttpError(400, "Amount must be greater than 0");
    if (item.amount > DRAFT_CAP) throw new HttpError(400, "Amount is too large");
    // A name in the prompt cannot introduce a worker who was not saved.
    if (!allowed.has(item.workerId)) throw new HttpError(400, "Unknown worker");
  }
  return items;
}

function itemJson(item: DraftItem) {
  return { worker_id: item.workerId, amount: item.amount.toString() };
}

async function saved(db: Db, businessId: string) {
  const result = await db.query<{ id: string; name: string | null; address: string }>(
    `SELECT u.id, u.display_name AS name, u.address
     FROM saved_workers s JOIN users u ON u.id = s.worker_id
     WHERE s.business_id = $1
     ORDER BY u.display_name`,
    [businessId],
  );
  return result.rows;
}

function diffMonths(
  current: Map<string, bigint> | undefined,
  previous: Map<string, bigint> | undefined,
) {
  const categories = new Set<string>([...(current?.keys() ?? []), ...(previous?.keys() ?? [])]);
  return [...categories].sort().map((category) => {
    const now = current?.get(category) ?? 0n;
    const before = previous?.get(category) ?? 0n;
    return { category, amount: now.toString(), previous: before.toString(), delta: (now - before).toString() };
  });
}
