import type { Api, BucketLine, Dashboard, Draft, Goal, HistoryBody, Insights, Plan, User, Worker } from "./types";
import { readPayLines } from "../lib/draft";
import { demoKes, parseTusd } from "../lib/money";
import { DEFAULT_SPLIT, splitAmount, type SplitBps } from "../lib/split";

// One account on this phone. It starts empty. A plan, a goal, and a payment
// are written here, then kept across a refresh. Nothing in this file is a
// chain balance, and a simulated payment is labelled when it is shown.

const STORAGE_KEY = "mshahara.ledger";

type Payment = {
  date: string;
  payer: string;
  amount: string;
  tx_hash: string;
  needs: string;
  wants: string;
  savings: string;
};

type Link = {
  slug: string;
  amount: string | null;
  label: string | null;
  payee_name: string;
};

type StoredDraft = {
  id: string;
  items: Array<{ worker_id: string; amount: string }>;
};

type Total = { month: string; category: string; amount: string };

type Ledger = {
  session: User | null;
  plan: Plan | null;
  goals: Goal[];
  workers: Worker[];
  links: Link[];
  payments: Payment[];
  buckets: BucketLine[];
  drafts: StoredDraft[];
  totals: Total[];
};

function emptyLedger(): Ledger {
  return {
    session: null,
    plan: null,
    goals: [],
    workers: [],
    links: [],
    payments: [],
    buckets: [],
    drafts: [],
    totals: [],
  };
}

function browserStorage(): Storage | null {
  try {
    if (typeof localStorage === "undefined") return null;
    return localStorage;
  } catch {
    return null;
  }
}

function readStored(): Ledger {
  const store = browserStorage();
  if (!store) return emptyLedger();
  const raw = store.getItem(STORAGE_KEY);
  if (!raw) return emptyLedger();
  try {
    const parsed = JSON.parse(raw) as Partial<Ledger>;
    return { ...emptyLedger(), ...parsed };
  } catch {
    return emptyLedger();
  }
}

let ledger = readStored();

function persist() {
  browserStorage()?.setItem(STORAGE_KEY, JSON.stringify(ledger));
}

export function resetLedger() {
  ledger = emptyLedger();
  persist();
}

export function reloadLedger() {
  ledger = readStored();
}

function plusMinutes(minutes: number): string {
  return new Date(Date.now() + minutes * 60_000).toISOString();
}

function bpsOf(current: Plan | null): SplitBps {
  if (!current) return DEFAULT_SPLIT;
  return { needs: current.needs_bps, wants: current.wants_bps, savings: current.savings_bps };
}

function isOpen(bucket: BucketLine, now: number): boolean {
  if (bucket.status === "withdrawn") return false;
  if (!bucket.unlock_at) return true;
  return new Date(bucket.unlock_at).getTime() <= now;
}

function dashboard(): Dashboard {
  const now = Date.now();
  const held = ledger.buckets.filter((bucket) => bucket.status !== "withdrawn");
  const available = held.filter((bucket) => isOpen(bucket, now)).reduce((sum, bucket) => sum + BigInt(bucket.amount), 0n);
  const locked = held.filter((bucket) => !isOpen(bucket, now)).reduce((sum, bucket) => sum + BigInt(bucket.amount), 0n);
  const waiting = held
    .map((bucket) => bucket.unlock_at)
    .filter((time): time is string => time !== null && new Date(time).getTime() > now)
    .sort();
  const current = ledger.goals.find((goal) => goal.is_current) ?? null;
  const saved = held
    .filter((bucket) => bucket.kind === "savings")
    .reduce((sum, bucket) => sum + BigInt(bucket.amount), 0n);
  return {
    available_now: available.toString(),
    locked: locked.toString(),
    next_unlock: waiting[0] ?? null,
    goal: current ? { name: current.name, saved: saved.toString(), target: current.target_amount } : null,
    buckets: held,
  };
}

function history(): HistoryBody {
  const months = new Map<string, { total: bigint; payers: Set<string> }>();
  for (const payment of ledger.payments) {
    const month = payment.date.slice(0, 7);
    const row = months.get(month) ?? { total: 0n, payers: new Set<string>() };
    row.total += BigInt(payment.amount);
    row.payers.add(payment.payer);
    months.set(month, row);
  }
  const people = new Set(ledger.payments.map((payment) => payment.payer));
  return {
    title: "Mshahara payment history",
    notice: "This does not show all income and is not a credit score.",
    payments: ledger.payments.map((payment) => ({
      date: payment.date,
      payer: payment.payer,
      amount: payment.amount,
      tx_hash: payment.tx_hash,
    })),
    months: [...months.entries()]
      .sort((a, b) => (a[0] < b[0] ? 1 : -1))
      .map(([month, row]) => ({ month, total: row.total.toString(), payers: row.payers.size })),
    distinct_payers: people.size,
  };
}

function sameName(left: string, right: string): boolean {
  return left.trim().toLowerCase() === right.trim().toLowerCase();
}

function insights(): Insights {
  if (ledger.totals.length > 0) {
    const months = [...new Set(ledger.totals.map((total) => total.month))].sort();
    const month = months[months.length - 1] ?? new Date().toISOString().slice(0, 7);
    const previous = months.length > 1 ? months[months.length - 2] ?? null : null;
    const names = [...new Set(ledger.totals.map((total) => total.category))];
    const changes = names.map((category) => {
      const current = ledger.totals.find((total) => total.month === month && total.category === category)?.amount ?? "0";
      const before = previous
        ? ledger.totals.find((total) => total.month === previous && total.category === category)?.amount ?? "0"
        : "0";
      return { category, current, previous: before, delta: (BigInt(current) - BigInt(before)).toString() };
    });
    return {
      month,
      previous,
      changes,
      summary: "These are estimates from the totals you saved.",
    };
  }
  const month = new Date().toISOString().slice(0, 7);
  const shares = { needs: 0n, wants: 0n, savings: 0n };
  for (const payment of ledger.payments) {
    shares.needs += BigInt(payment.needs);
    shares.wants += BigInt(payment.wants);
    shares.savings += BigInt(payment.savings);
  }
  const changes = (["needs", "wants", "savings"] as const)
    .filter((kind) => shares[kind] > 0n)
    .map((kind) => ({
      category: kind,
      current: shares[kind].toString(),
      previous: "0",
      delta: shares[kind].toString(),
    }));
  return {
    month,
    previous: null,
    changes,
    summary: changes.length > 0 ? "These shares come from payments through Mshahara. They are estimates, not a judgement." : "",
  };
}

export const mockApi: Api = {
  async nonce(address) {
    return { message: `Sign in to Mshahara\n${address}\nmock-nonce` };
  },
  async verify(body) {
    ledger.session = {
      id: ledger.session?.id ?? crypto.randomUUID(),
      address: body.address,
      role: body.role === "business" ? "business" : "earner",
      display_name: body.display_name ?? ledger.session?.display_name ?? null,
      phone: null,
    };
    persist();
    return ledger.session;
  },
  async me() {
    if (!ledger.session) throw new Error("Sign in required");
    return ledger.session;
  },
  async logout() {
    ledger.session = null;
    persist();
  },
  async plan() {
    return ledger.session ? ledger.plan : null;
  },
  async savePlan(body) {
    ledger.plan = { ...body, onchain_ref: null };
    persist();
    return ledger.plan;
  },
  async goals() {
    return ledger.goals;
  },
  async createGoal(body) {
    const id = crypto.randomUUID();
    if (body.is_current) ledger.goals = ledger.goals.map((goal) => ({ ...goal, is_current: false }));
    ledger.goals = [
      ...ledger.goals,
      {
        id,
        name: body.name,
        target_amount: body.target_amount,
        unlock_at: body.unlock_at ?? null,
        mode: body.mode,
        penalty_address: body.penalty_address ?? null,
        penalty_bps: body.penalty_bps ?? null,
        is_current: body.is_current === true,
      },
    ];
    persist();
    return { id };
  },
  async setCurrentGoal(id) {
    if (!ledger.goals.some((goal) => goal.id === id)) throw new Error("Goal not found");
    ledger.goals = ledger.goals.map((goal) => ({ ...goal, is_current: goal.id === id }));
    persist();
  },
  async createLink(body) {
    const slug = `link-${ledger.links.length + 1}`;
    ledger.links.push({
      slug,
      amount: body.amount ?? null,
      label: body.label ?? null,
      payee_name: ledger.session?.display_name ?? "them",
    });
    persist();
    return { slug };
  },
  async publicLink(slug) {
    const link = ledger.links.find((item) => item.slug === slug);
    if (!link) throw new Error("Pay link not found");
    const split = bpsOf(ledger.plan);
    return {
      payee_name: link.payee_name,
      label: link.label,
      amount: link.amount,
      needs_bps: split.needs,
      wants_bps: split.wants,
      savings_bps: split.savings,
    };
  },
  async quote(slug, amount) {
    const link = ledger.links.find((item) => item.slug === slug);
    if (!link) throw new Error("Pay link not found");
    const value = BigInt(amount);
    if (link.amount && BigInt(link.amount) !== value) throw new Error("This link has a fixed amount");
    const split = splitAmount(value, bpsOf(ledger.plan));
    return {
      payee_name: link.payee_name,
      amount: value.toString(),
      fee: split.fee.toString(),
      payer_total: split.payerTotal.toString(),
      needs: split.needs.toString(),
      wants: split.wants.toString(),
      savings: split.savings.toString(),
      unlocks: {
        needs: new Date(Date.now() - 60_000).toISOString(),
        wants: plusMinutes(10),
        savings: plusMinutes(30),
      },
    };
  },
  async dashboard() {
    return dashboard();
  },
  async history() {
    return history();
  },
  async exportCsv() {
    const lines = [
      "Mshahara payment history",
      "This does not show all income and is not a credit score.",
      "date,payer,amount,reference",
      ...ledger.payments.map((payment) => `${payment.date},${payment.payer},${payment.amount},${payment.tx_hash}`),
    ];
    return lines.join("\n");
  },
  async simPay(body) {
    const link = ledger.links.find((item) => item.slug === body.slug);
    if (!link) throw new Error("Pay link not found");
    const amount = BigInt(body.amount);
    if (link.amount && BigInt(link.amount) !== amount) throw new Error("This link has a fixed amount");
    const split = splitAmount(amount, bpsOf(ledger.plan));
    const txHash = `sim-${crypto.randomUUID()}`;
    const when = new Date().toISOString();
    ledger.payments = [
      ...ledger.payments,
      {
        date: when,
        payer: body.payer_name || "Payer",
        amount: amount.toString(),
        tx_hash: txHash,
        needs: split.needs.toString(),
        wants: split.wants.toString(),
        savings: split.savings.toString(),
      },
    ];
    const unlocks = {
      needs: new Date(Date.now() - 60_000).toISOString(),
      wants: plusMinutes(10),
      savings: plusMinutes(30),
    };
    const shares = [
      ["needs", split.needs, unlocks.needs],
      ["wants", split.wants, unlocks.wants],
      ["savings", split.savings, unlocks.savings],
    ] as const;
    ledger.buckets = [
      ...ledger.buckets,
      ...shares.map(([kind, share, unlock]) => ({
        id: `${txHash}-${kind}`,
        kind,
        amount: share.toString(),
        unlock_at: unlock,
        status: "locked" as const,
      })),
    ];
    persist();
    return {
      source: "mpesa_sim" as const,
      notice: "Simulated shillings. Not an M-Pesa payment and not real money.",
      tx_hash: txHash,
      amount: amount.toString(),
      fee: split.fee.toString(),
      kes: demoKes(amount).toString(),
      rate: "130 KES per 1 tUSD, demo constant",
    };
  },
  async syncBucket(id) {
    const bucket = ledger.buckets.find((item) => item.id === id);
    if (!bucket) throw new Error("That money is not on this account.");
    if (bucket.status === "withdrawn") return { id, status: "withdrawn" };
    if (bucket.unlock_at && new Date(bucket.unlock_at).getTime() > Date.now()) {
      throw new Error("This money is not open yet.");
    }
    bucket.status = "withdrawn";
    persist();
    return { id, status: "withdrawn" };
  },
  async workers() {
    return ledger.workers;
  },
  async addWorker(workerId) {
    const name = workerId.trim();
    if (name.length === 0) throw new Error("Say who you are adding.");
    if (ledger.workers.some((worker) => worker.name !== null && sameName(worker.name, name))) return;
    ledger.workers = [...ledger.workers, { id: crypto.randomUUID(), name, address: "On this phone" }];
    persist();
  },
  async draft(message): Promise<Draft> {
    const lines = readPayLines(message);
    if (lines.length === 0) return { question: "Name each saved worker and the amount in tUSD." };
    const missing: string[] = [];
    const items: Array<{ worker_id: string; amount: string }> = [];
    for (const line of lines) {
      const amount = parseTusd(line.amount);
      if (!amount || amount <= 0n) return { question: "Enter an amount greater than zero for each person." };
      const worker = ledger.workers.find((item) => item.name !== null && sameName(item.name, line.name));
      if (!worker) {
        missing.push(line.name);
        continue;
      }
      const existing = items.find((item) => item.worker_id === worker.id);
      if (existing) existing.amount = amount.toString();
      else items.push({ worker_id: worker.id, amount: amount.toString() });
    }
    if (missing.length > 0) {
      const people = missing.length === 1 ? missing[0] : `${missing.slice(0, -1).join(", ")} and ${missing[missing.length - 1]}`;
      return { question: `Add ${people} to your team first. A draft only includes people you have added.` };
    }
    const id = crypto.randomUUID();
    ledger.drafts = [...ledger.drafts, { id, items }];
    persist();
    return { batch_id: id, status: "draft", items };
  },
  async approve(batchId) {
    const draft = ledger.drafts.find((item) => item.id === batchId);
    if (!draft) throw new Error("That draft is gone. Ask again.");
    return {
      batch_id: batchId,
      status: "approved" as const,
      sign: draft.items.map((item) => {
        const worker = ledger.workers.find((person) => person.id === item.worker_id);
        return { worker_id: item.worker_id, address: worker?.address ?? "", amount: item.amount };
      }),
    };
  },
  async insights() {
    return insights();
  },
  async saveTotals(month, totals) {
    ledger.totals = [
      ...ledger.totals.filter((total) => total.month !== month),
      ...totals.map((total) => ({ month, category: total.category, amount: total.amount })),
    ];
    persist();
  },
  async saveRule() {},
};
