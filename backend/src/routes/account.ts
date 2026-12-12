import { randomBytes, randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { requireUser } from "../auth/session.js";
import type { Db } from "../db/index.js";
import { asDate, HttpError, money, parseBody } from "../http.js";
import { unlockDates } from "../services/clock.js";
import type { Runtime } from "../services/runtime.js";
import { splitAmount, SplitError } from "../services/split.js";

const planBody = z
  .object({
    needs_bps: z.number().int().min(0).max(10000),
    wants_bps: z.number().int().min(0).max(10000),
    savings_bps: z.number().int().min(0).max(10000),
    rent_day: z.number().int().min(1).max(28),
  })
  .strict();

const goalBody = z
  .object({
    name: z.string().min(1).max(80),
    target_amount: z.string().regex(/^[1-9]\d*$/),
    unlock_at: z.string().datetime().nullable().optional(),
    mode: z.enum(["flexible", "locked"]),
    penalty_address: z.string().min(1).max(200).nullable().optional(),
    penalty_bps: z.number().int().min(100).max(2000).nullable().optional(),
    is_current: z.boolean().optional(),
  })
  .strict();

const linkBody = z
  .object({
    amount: z.string().regex(/^[1-9]\d*$/).nullable().optional(),
    label: z.string().min(1).max(80).nullable().optional(),
  })
  .strict();

type PlanRow = {
  needs_bps: number;
  wants_bps: number;
  savings_bps: number;
  rent_day: number;
  onchain_ref: string | null;
};

type GoalRow = {
  id: string;
  name: string;
  target_amount: string | number | bigint;
  unlock_at: Date | string | null;
  mode: "flexible" | "locked";
  penalty_address: string | null;
  penalty_bps: number | null;
  is_current: boolean;
};

export function registerAccount(app: FastifyInstance, db: Db, runtime: Runtime) {
  const guard = requireUser(db, runtime);

  app.get("/plan", { preHandler: guard }, async (request) => {
    const plan = await ownPlan(db, request.user!.id);
    if (!plan) throw new HttpError(404, "No plan yet");
    return plan;
  });

  app.put("/plan", { preHandler: guard }, async (request) => {
    const body = parseBody(planBody, request.body);
    if (body.needs_bps + body.wants_bps + body.savings_bps !== 10000) {
      throw new HttpError(400, "percentages must total 10000");
    }
    await db.query(
      `INSERT INTO plans (user_id, needs_bps, wants_bps, savings_bps, rent_day)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (user_id) DO UPDATE SET
         needs_bps = EXCLUDED.needs_bps,
         wants_bps = EXCLUDED.wants_bps,
         savings_bps = EXCLUDED.savings_bps,
         rent_day = EXCLUDED.rent_day`,
      [request.user!.id, body.needs_bps, body.wants_bps, body.savings_bps, body.rent_day],
    );
    return ownPlan(db, request.user!.id);
  });

  app.get("/goals", { preHandler: guard }, async (request) => {
    const result = await db.query<GoalRow>(
      `SELECT id, name, target_amount, unlock_at, mode, penalty_address, penalty_bps, is_current
       FROM goals WHERE user_id = $1 ORDER BY created_at`,
      [request.user!.id],
    );
    return { goals: result.rows.map(goalJson) };
  });

  app.post("/goals", { preHandler: guard }, async (request) => {
    const body = parseBody(goalBody, request.body);
    if (body.mode === "locked") {
      if (!body.penalty_address || body.penalty_bps === undefined || body.penalty_bps === null) {
        throw new HttpError(400, "A locked goal needs a penalty address and a penalty rate");
      }
      if (body.penalty_address === request.user!.address) {
        throw new HttpError(400, "The penalty cannot be paid to the owner");
      }
    }
    if (body.mode === "flexible" && (body.penalty_address || body.penalty_bps)) {
      throw new HttpError(400, "A flexible goal has no penalty");
    }
    const id = randomUUID();
    const current = body.is_current === true;
    if (current) {
      await db.query("UPDATE goals SET is_current = FALSE WHERE user_id = $1", [request.user!.id]);
    }
    await db.query(
      `INSERT INTO goals
        (id, user_id, name, target_amount, unlock_at, mode, penalty_address, penalty_bps, is_current)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        id,
        request.user!.id,
        body.name,
        body.target_amount,
        body.unlock_at ?? null,
        body.mode,
        body.mode === "locked" ? body.penalty_address : null,
        body.mode === "locked" ? body.penalty_bps : null,
        current,
      ],
    );
    return { id };
  });

  app.put("/goals/:id/current", { preHandler: guard }, async (request) => {
    const id = (request.params as { id: string }).id;
    const owned = await db.query("SELECT id FROM goals WHERE id = $1 AND user_id = $2", [
      id,
      request.user!.id,
    ]);
    // Someone else's goal id is not found, rather than revealed.
    if (owned.rows.length === 0) throw new HttpError(404, "Goal not found");
    await db.query("UPDATE goals SET is_current = FALSE WHERE user_id = $1", [request.user!.id]);
    await db.query("UPDATE goals SET is_current = TRUE WHERE id = $1 AND user_id = $2", [
      id,
      request.user!.id,
    ]);
    return { id, is_current: true };
  });

  app.post("/links", { preHandler: guard }, async (request) => {
    const body = parseBody(linkBody, request.body);
    const plan = await ownPlan(db, request.user!.id);
    if (!plan) throw new HttpError(409, "Set a plan before creating a pay link");
    const slug = randomBytes(18).toString("base64url");
    await db.query(
      "INSERT INTO pay_links (slug, user_id, amount, label) VALUES ($1, $2, $3, $4)",
      [slug, request.user!.id, body.amount ?? null, body.label ?? null],
    );
    return { slug };
  });

  // Public. Name and split only: no phone, address, or payment history.
  app.get("/links/:slug", async (request) => {
    const link = await publicLink(db, (request.params as { slug: string }).slug);
    return link;
  });

  app.get("/links/:slug/quote", async (request) => {
    const slug = (request.params as { slug: string }).slug;
    const query = request.query as { amount?: string };
    const link = await linkRow(db, slug);
    if (!link) throw new HttpError(404, "Pay link not found");
    const amount = quoteAmount(link.amount, query.amount);
    let split;
    try {
      split = splitAmount({
        amount,
        needsBps: link.needs_bps,
        wantsBps: link.wants_bps,
        savingsBps: link.savings_bps,
        feeBps: runtime.feeBps,
      });
    } catch (error) {
      if (error instanceof SplitError) throw new HttpError(400, error.message);
      throw error;
    }
    const dates = unlockDates(
      runtime.now(),
      runtime.clock,
      link.rent_day,
      link.goal_unlock ? asDate(link.goal_unlock) : null,
    );
    return {
      payee_name: link.display_name,
      amount: money(amount),
      fee: money(split.fee),
      payer_total: money(split.payerTotal),
      needs: money(split.needs),
      wants: money(split.wants),
      savings: money(split.savings),
      unlocks: {
        needs: dates.needs.toISOString(),
        wants: dates.wants.toISOString(),
        savings: dates.savings ? dates.savings.toISOString() : null,
      },
    };
  });
}

function quoteAmount(fixed: string | number | bigint | null, query: string | undefined): bigint {
  if (query !== undefined && !/^[1-9]\d*$/.test(query)) {
    throw new HttpError(400, "amount must be a positive integer in base units");
  }
  const asked = query === undefined ? null : BigInt(query);
  if (fixed !== null && fixed !== undefined) {
    const locked = BigInt(fixed);
    if (asked !== null && asked !== locked) {
      throw new HttpError(400, "This link has a fixed amount");
    }
    return locked;
  }
  if (asked === null) throw new HttpError(400, "amount is required");
  return asked;
}

async function ownPlan(db: Db, userId: string) {
  const result = await db.query<PlanRow>(
    `SELECT needs_bps, wants_bps, savings_bps, rent_day, onchain_ref
     FROM plans WHERE user_id = $1`,
    [userId],
  );
  return result.rows[0] ?? null;
}

async function publicLink(db: Db, slug: string) {
  const link = await linkRow(db, slug);
  if (!link) throw new HttpError(404, "Pay link not found");
  return {
    payee_name: link.display_name,
    label: link.label,
    amount: link.amount === null ? null : money(BigInt(link.amount)),
    needs_bps: link.needs_bps,
    wants_bps: link.wants_bps,
    savings_bps: link.savings_bps,
  };
}

type LinkRow = {
  display_name: string | null;
  label: string | null;
  amount: string | number | bigint | null;
  needs_bps: number;
  wants_bps: number;
  savings_bps: number;
  rent_day: number;
  goal_unlock: Date | string | null;
};

async function linkRow(db: Db, slug: string): Promise<LinkRow | null> {
  const result = await db.query<LinkRow>(
    `SELECT u.display_name, l.label, l.amount,
            p.needs_bps, p.wants_bps, p.savings_bps, p.rent_day,
            g.unlock_at AS goal_unlock
     FROM pay_links l
     JOIN users u ON u.id = l.user_id
     JOIN plans p ON p.user_id = l.user_id
     LEFT JOIN goals g ON g.user_id = l.user_id AND g.is_current
     WHERE l.slug = $1`,
    [slug],
  );
  const row = result.rows[0];
  if (!row) return null;
  return { ...row, goal_unlock: row.goal_unlock ? asDate(row.goal_unlock) : null };
}

function goalJson(row: GoalRow) {
  return {
    id: row.id,
    name: row.name,
    target_amount: money(BigInt(row.target_amount)),
    unlock_at: row.unlock_at ? asDate(row.unlock_at).toISOString() : null,
    mode: row.mode,
    penalty_address: row.penalty_address,
    penalty_bps: row.penalty_bps,
    is_current: row.is_current,
  };
}
