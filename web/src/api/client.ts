import { mockApi } from "./mock";
import type { Api, Dashboard, Goal, HistoryBody, Insights, Plan, User, Worker } from "./types";

export const useMocks = import.meta.env.VITE_USE_MOCKS !== "false";
export const demoTimers = import.meta.env.VITE_DEMO_TIMERS !== "false";

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`/api${path}`, {
    credentials: "include",
    ...init,
    headers: {
      ...(init?.body ? { "content-type": "application/json" } : {}),
      ...init?.headers,
    },
  });
  const text = await response.text();
  const data = text ? (JSON.parse(text) as { error?: { message?: string } }) : null;
  if (!response.ok) {
    throw new Error(data?.error?.message ?? "Something went wrong. Try again.");
  }
  return data as T;
}

function json(body: unknown): RequestInit {
  return { method: "POST", body: JSON.stringify(body) };
}

const liveApi: Api = {
  nonce: (address) => request("/auth/nonce", json({ address })),
  verify: (body) => request("/auth/verify", json(body)),
  me: () => request<User>("/me"),
  logout: () => request("/auth/logout", { method: "POST" }),
  async plan() {
    const response = await fetch("/api/plan", { credentials: "include" });
    if (response.status === 404) return null;
    const data = (await response.json()) as Plan & { error?: { message?: string } };
    if (!response.ok) throw new Error(data.error?.message ?? "Could not load your plan");
    return data;
  },
  savePlan: (body) => request("/plan", { method: "PUT", body: JSON.stringify(body) }),
  async goals() {
    const data = await request<{ goals: Goal[] }>("/goals");
    return data.goals;
  },
  createGoal: (body) => request("/goals", json(body)),
  setCurrentGoal: (id) => request(`/goals/${id}/current`, { method: "PUT" }),
  createLink: (body) => request("/links", json(body)),
  publicLink: (slug) => request(`/links/${slug}`),
  quote: (slug, amount) => request(`/links/${slug}/quote?amount=${amount}`),
  async dashboard() {
    const data = await request<Omit<Dashboard, "buckets">>("/dashboard");
    return { ...data, buckets: [] };
  },
  history: () => request<HistoryBody>("/history"),
  async exportCsv() {
    const response = await fetch("/api/history/export.csv", { credentials: "include" });
    if (!response.ok) throw new Error("Could not download the file");
    return response.text();
  },
  simPay: (body) => request("/sim/mpesa/pay", json(body)),
  syncBucket: (id) => request(`/buckets/${id}/sync`, { method: "POST" }),
  async workers() {
    const data = await request<{ workers: Worker[] }>("/workers");
    return data.workers;
  },
  addWorker: (workerId) => request("/workers", json({ worker_id: workerId })),
  draft: (message) => request("/agent/draft", json({ message })),
  approve: (batchId) => request(`/batches/${batchId}/approve`, { method: "POST" }),
  insights: () => request<Insights>("/insights"),
  saveTotals: (month, totals) => request("/insights/totals", { method: "PUT", body: JSON.stringify({ month, totals }) }),
  saveRule: (merchant, category) =>
    request("/insights/rules", { method: "PUT", body: JSON.stringify({ merchant, category }) }),
};

export const api: Api = useMocks ? mockApi : liveApi;
