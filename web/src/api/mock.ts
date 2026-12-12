import type { Api, Dashboard, Draft, Goal, HistoryBody, Plan, User, Worker } from "./types";
import { splitAmount } from "../lib/split";
import { demoKes } from "../lib/money";

const user: User = {
  id: "11111111-1111-4111-8111-111111111111",
  address: "addr_test1qzamina000000000000000000000000000000000000000000000000",
  role: "earner",
  display_name: "Amina",
  phone: null,
};

let plan: Plan = {
  needs_bps: 5000,
  wants_bps: 3000,
  savings_bps: 2000,
  rent_day: 5,
  onchain_ref: null,
};

let goals: Goal[] = [
  {
    id: "22222222-2222-4222-8222-222222222222",
    name: "New laptop",
    target_amount: "80000000000",
    unlock_at: new Date(Date.now() + 30 * 60_000).toISOString(),
    mode: "locked",
    penalty_address: "addr_test1qzpenalty000000000000000000000000000000000000000000000",
    penalty_bps: 500,
    is_current: true,
  },
];

const workers: Worker[] = [
  {
    id: "33333333-3333-4333-8333-333333333333",
    name: "Juma",
    address: "addr_test1qzjuma000000000000000000000000000000000000000000000000",
  },
  {
    id: "44444444-4444-4444-8444-444444444444",
    name: "Neema",
    address: "addr_test1qzneema00000000000000000000000000000000000000000000000",
  },
];

const links = new Map<string, { amount: string | null; label: string | null }>([
  ["amina-demo", { amount: null, label: "Design work" }],
]);

function plusMinutes(minutes: number): string {
  return new Date(Date.now() + minutes * 60_000).toISOString();
}

function bpsOf(current: Plan) {
  return { needs: current.needs_bps, wants: current.wants_bps, savings: current.savings_bps };
}

function dashboard(): Dashboard {
  return {
    available_now: "4200000000",
    locked: "18000000000",
    next_unlock: plusMinutes(6),
    goal: { name: "New laptop", saved: "12000000000", target: "80000000000" },
    buckets: [
      {
        id: "bucket-needs",
        kind: "needs",
        amount: "4200000000",
        unlock_at: new Date(Date.now() - 60_000).toISOString(),
        status: "locked",
      },
      {
        id: "bucket-wants",
        kind: "wants",
        amount: "1800000000",
        unlock_at: plusMinutes(10),
        status: "locked",
      },
      {
        id: "bucket-savings",
        kind: "savings",
        amount: "12000000000",
        unlock_at: plusMinutes(30),
        status: "locked",
      },
    ],
  };
}

const history: HistoryBody = {
  title: "Mshahara payment history",
  notice: "This does not show all income and is not a credit score.",
  payments: [
    {
      date: "2026-06-12T09:00:00.000Z",
      payer: "Studio North",
      amount: "25000000000",
      tx_hash: "ab".repeat(32),
    },
    {
      date: "2026-06-02T09:00:00.000Z",
      payer: "Juma",
      amount: "8000000000",
      tx_hash: "cd".repeat(32),
    },
  ],
  months: [
    { month: "2026-06", total: "33000000000", payers: 2 },
    { month: "2026-05", total: "21000000000", payers: 1 },
  ],
  distinct_payers: 2,
};

let session: User | null = null;

export const mockApi: Api = {
  async nonce(address) {
    return { message: `Sign in to Mshahara\n${address}\nmock-nonce` };
  },
  async verify(body) {
    session = {
      ...user,
      address: body.address,
      display_name: body.display_name ?? user.display_name,
      role: body.role ?? "earner",
    };
    return session;
  },
  async me() {
    if (!session) throw new Error("Sign in required");
    return session;
  },
  async logout() {
    session = null;
  },
  async plan() {
    return session ? plan : null;
  },
  async savePlan(body) {
    plan = { ...body, onchain_ref: null };
    return plan;
  },
  async goals() {
    return goals;
  },
  async createGoal(body) {
    const id = crypto.randomUUID();
    if (body.is_current) goals = goals.map((goal) => ({ ...goal, is_current: false }));
    goals = [
      ...goals,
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
    return { id };
  },
  async setCurrentGoal(id) {
    if (!goals.some((goal) => goal.id === id)) throw new Error("Goal not found");
    goals = goals.map((goal) => ({ ...goal, is_current: goal.id === id }));
  },
  async createLink(body) {
    const slug = `link-${links.size + 1}`;
    links.set(slug, { amount: body.amount ?? null, label: body.label ?? null });
    return { slug };
  },
  async publicLink(slug) {
    const link = links.get(slug);
    if (!link) throw new Error("Pay link not found");
    return {
      payee_name: session?.display_name ?? "Amina",
      label: link.label,
      amount: link.amount,
      needs_bps: plan.needs_bps,
      wants_bps: plan.wants_bps,
      savings_bps: plan.savings_bps,
    };
  },
  async quote(slug, amount) {
    const link = links.get(slug);
    if (!link) throw new Error("Pay link not found");
    const value = BigInt(amount);
    if (link.amount && BigInt(link.amount) !== value) throw new Error("This link has a fixed amount");
    const split = splitAmount(value, bpsOf(plan));
    return {
      payee_name: session?.display_name ?? "Amina",
      amount: value.toString(),
      fee: split.fee.toString(),
      payer_total: split.payerTotal.toString(),
      needs: split.needs.toString(),
      wants: split.wants.toString(),
      savings: split.savings.toString(),
      unlocks: {
        needs: plusMinutes(6),
        wants: plusMinutes(10),
        savings: plusMinutes(30),
      },
    };
  },
  async dashboard() {
    return dashboard();
  },
  async history() {
    return history;
  },
  async exportCsv() {
    return "Mshahara payment history\nThis does not show all income and is not a credit score.\n";
  },
  async simPay(body) {
    const amount = BigInt(body.amount);
    const split = splitAmount(amount, bpsOf(plan));
    return {
      source: "mpesa_sim",
      notice: "Simulated shillings. Not an M-Pesa payment and not real money.",
      tx_hash: `sim-${crypto.randomUUID()}`,
      amount: amount.toString(),
      fee: split.fee.toString(),
      kes: demoKes(amount).toString(),
      rate: "130 KES per 1 tUSD, demo constant",
    };
  },
  async syncBucket(id) {
    return { id, status: "withdrawn" };
  },
  async workers() {
    return workers;
  },
  async addWorker(workerId) {
    if (workers.some((worker) => worker.id === workerId)) return;
    workers.push({ id: workerId, name: "New worker", address: "addr_test1qzworker" });
  },
  async draft(message): Promise<Draft> {
    if (!/juma|neema|pay/i.test(message)) {
      return { question: "Name each saved worker and the amount in tUSD." };
    }
    return {
      batch_id: "batch-demo",
      status: "draft",
      items: [
        { worker_id: workers[0]!.id, amount: "5000000000" },
        { worker_id: workers[1]!.id, amount: "3000000000" },
      ],
    };
  },
  async approve(batchId) {
    return {
      batch_id: batchId,
      status: "approved",
      sign: workers.slice(0, 2).map((worker, index) => ({
        worker_id: worker.id,
        address: worker.address,
        amount: index === 0 ? "5000000000" : "3000000000",
      })),
    };
  },
  async insights() {
    return {
      month: "2026-06",
      previous: "2026-05",
      changes: [
        { category: "needs", current: "15000000000", previous: "10000000000", delta: "5000000000" },
        { category: "wants", current: "6000000000", previous: "8000000000", delta: "-2000000000" },
      ],
      summary: "Needs were higher than last month. Wants were lower. These are estimates from the totals you saved.",
    };
  },
  async saveTotals() {},
  async saveRule() {},
};
