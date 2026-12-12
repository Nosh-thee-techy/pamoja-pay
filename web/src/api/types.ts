export type Role = "earner" | "business";

export type User = {
  id: string;
  address: string;
  role: Role;
  display_name: string | null;
  phone: string | null;
};

export type Plan = {
  needs_bps: number;
  wants_bps: number;
  savings_bps: number;
  rent_day: number;
  onchain_ref: string | null;
};

export type Goal = {
  id: string;
  name: string;
  target_amount: string;
  unlock_at: string | null;
  mode: "flexible" | "locked";
  penalty_address: string | null;
  penalty_bps: number | null;
  is_current: boolean;
};

export type PublicLink = {
  payee_name: string | null;
  label: string | null;
  amount: string | null;
  needs_bps: number;
  wants_bps: number;
  savings_bps: number;
};

export type Quote = {
  payee_name: string | null;
  amount: string;
  fee: string;
  payer_total: string;
  needs: string;
  wants: string;
  savings: string;
  unlocks: { needs: string; wants: string; savings: string | null };
};

export type BucketKind = "needs" | "wants" | "savings";

export type BucketLine = {
  id: string;
  kind: BucketKind;
  amount: string;
  unlock_at: string | null;
  status: "locked" | "break_requested" | "withdrawn";
};

export type Dashboard = {
  available_now: string;
  locked: string;
  next_unlock: string | null;
  goal: { name: string | null; saved: string; target: string } | null;
  buckets: BucketLine[];
};

export type HistoryBody = {
  title: string;
  notice: string;
  payments: Array<{ date: string; payer: string; amount: string; tx_hash: string }>;
  months: Array<{ month: string; total: string; payers: number }>;
  distinct_payers: number;
};

export type Worker = { id: string; name: string | null; address: string };

export type Draft =
  | { question: string }
  | {
      batch_id: string;
      status: "draft";
      items: Array<{ worker_id: string; amount: string }>;
    };

export type Approved = {
  batch_id: string;
  status: "approved";
  sign: Array<{ worker_id: string; address: string; amount: string }>;
};

export type InsightChange = { category: string; current: string; previous: string; delta: string };

export type Insights = {
  month: string;
  previous: string | null;
  changes: InsightChange[];
  summary: string;
};

export type SimReceipt = {
  source: "mpesa_sim";
  notice: string;
  tx_hash: string;
  amount: string;
  fee: string;
  kes: string;
  rate: string;
};

export type Api = {
  nonce: (address: string) => Promise<{ message: string }>;
  verify: (body: {
    address: string;
    signature: string;
    key: string;
    display_name?: string;
    role?: Role;
  }) => Promise<User>;
  me: () => Promise<User>;
  logout: () => Promise<void>;
  plan: () => Promise<Plan | null>;
  savePlan: (body: Omit<Plan, "onchain_ref">) => Promise<Plan>;
  goals: () => Promise<Goal[]>;
  createGoal: (body: {
    name: string;
    target_amount: string;
    unlock_at?: string | null;
    mode: "flexible" | "locked";
    penalty_address?: string | null;
    penalty_bps?: number | null;
    is_current?: boolean;
  }) => Promise<{ id: string }>;
  setCurrentGoal: (id: string) => Promise<void>;
  createLink: (body: { amount?: string | null; label?: string | null }) => Promise<{ slug: string }>;
  publicLink: (slug: string) => Promise<PublicLink>;
  quote: (slug: string, amount: string) => Promise<Quote>;
  dashboard: () => Promise<Dashboard>;
  history: () => Promise<HistoryBody>;
  exportCsv: () => Promise<string>;
  simPay: (body: { slug: string; amount: string; payer_name: string }) => Promise<SimReceipt>;
  syncBucket: (id: string) => Promise<{ id: string; status: string }>;
  workers: () => Promise<Worker[]>;
  addWorker: (workerId: string) => Promise<void>;
  draft: (message: string) => Promise<Draft>;
  approve: (batchId: string) => Promise<Approved>;
  insights: () => Promise<Insights>;
  saveTotals: (month: string, totals: Array<{ category: string; amount: string }>) => Promise<void>;
  saveRule: (merchant: string, category: string) => Promise<void>;
};
