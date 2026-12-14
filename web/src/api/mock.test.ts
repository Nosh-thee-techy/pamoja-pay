import { beforeEach, describe, expect, it } from "vitest";
import { mockApi, reloadLedger, resetLedger } from "./mock";

const memory = new Map<string, string>();

beforeEach(() => {
  memory.clear();
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (key: string) => memory.get(key) ?? null,
      setItem: (key: string, value: string) => memory.set(key, value),
      removeItem: (key: string) => memory.delete(key),
      clear: () => memory.clear(),
    },
  });
  resetLedger();
});

describe("a new account", () => {
  it("has no money, no goal, and no payments", async () => {
    const dash = await mockApi.dashboard();
    const past = await mockApi.history();
    expect(dash.available_now).toBe("0");
    expect(dash.locked).toBe("0");
    expect(dash.goal).toBeNull();
    expect(dash.buckets).toEqual([]);
    expect(past.payments).toEqual([]);
    expect(past.distinct_payers).toBe(0);
  });

  it("shows the goal she saved, with nothing set aside yet", async () => {
    await mockApi.verify({ address: "addr_test1", signature: "x", key: "k", display_name: "Amina", role: "earner" });
    await mockApi.savePlan({ needs_bps: 5000, wants_bps: 3000, savings_bps: 2000, rent_day: 5 });
    await mockApi.createGoal({
      name: "School fees",
      target_amount: "80000000000",
      mode: "locked",
      penalty_address: "addr_test1qp",
      penalty_bps: 500,
      is_current: true,
    });
    const dash = await mockApi.dashboard();
    expect(dash.goal).toEqual({ name: "School fees", saved: "0", target: "80000000000" });
    expect((await mockApi.plan())?.needs_bps).toBe(5000);
  });
});

describe("a simulated payment", () => {
  it("lands as her split, and only the open share can be claimed", async () => {
    await mockApi.verify({ address: "addr_test1", signature: "x", key: "k", display_name: "Amina", role: "earner" });
    await mockApi.createGoal({
      name: "School fees",
      target_amount: "80000000000",
      mode: "flexible",
      is_current: true,
    });
    const { slug } = await mockApi.createLink({ amount: "1000000000", label: "Design work" });
    const receipt = await mockApi.simPay({ slug, amount: "1000000000", payer_name: "Studio North" });
    expect(receipt.notice).toContain("Simulated");
    expect(receipt.tx_hash.startsWith("sim-")).toBe(true);

    const dash = await mockApi.dashboard();
    const byKind = Object.fromEntries(dash.buckets.map((bucket) => [bucket.kind, bucket]));
    expect(byKind.needs?.amount).toBe("500000000");
    expect(byKind.wants?.amount).toBe("300000000");
    expect(byKind.savings?.amount).toBe("200000000");
    expect(dash.available_now).toBe("500000000");
    expect(dash.locked).toBe("500000000");
    expect(dash.goal?.saved).toBe("200000000");

    const past = await mockApi.history();
    expect(past.payments.map((payment) => payment.payer)).toEqual(["Studio North"]);
    expect(past.distinct_payers).toBe(1);

    const wants = byKind.wants?.id ?? "";
    await expect(mockApi.syncBucket(wants)).rejects.toThrow(/not open yet/);
    const needs = byKind.needs?.id ?? "";
    await mockApi.syncBucket(needs);
    const after = await mockApi.dashboard();
    expect(after.available_now).toBe("0");
    expect(after.buckets.some((bucket) => bucket.kind === "needs")).toBe(false);
    expect(after.locked).toBe("500000000");
  });
});

describe("a payroll draft", () => {
  it("uses her words and only people she added", async () => {
    const refused = await mockApi.draft("Pay Juma 5000 and Neema 3000");
    expect("question" in refused).toBe(true);

    await mockApi.addWorker("Juma");
    await mockApi.addWorker("Neema");
    const draft = await mockApi.draft("Pay Juma 5,000 and Neema 3000");
    if ("question" in draft) throw new Error(draft.question);
    expect(draft.items.map((item) => item.amount).sort()).toEqual(["3000000000", "5000000000"]);

    const approved = await mockApi.approve(draft.batch_id);
    expect(approved.status).toBe("approved");
    expect(approved.sign.map((item) => item.amount).sort()).toEqual(["3000000000", "5000000000"]);
    expect((await mockApi.history()).payments).toEqual([]);
  });

  it("asks again when one name is not on the team", async () => {
    await mockApi.addWorker("Juma");
    const draft = await mockApi.draft("Pay Juma 5000 and Neema 3000");
    expect(draft).toEqual({
      question: "Add Neema to your team first. A draft only includes people you have added.",
    });
  });
});

describe("refresh", () => {
  it("keeps the plan, the goal, and the payment", async () => {
    await mockApi.verify({ address: "addr_test1", signature: "x", key: "k", display_name: "Amina", role: "earner" });
    await mockApi.savePlan({ needs_bps: 5000, wants_bps: 3000, savings_bps: 2000, rent_day: 5 });
    await mockApi.createGoal({ name: "School fees", target_amount: "80000000000", mode: "flexible", is_current: true });
    const { slug } = await mockApi.createLink({ amount: null, label: null });
    await mockApi.simPay({ slug, amount: "1000000000", payer_name: "Studio North" });
    reloadLedger();
    expect((await mockApi.me()).display_name).toBe("Amina");
    expect((await mockApi.dashboard()).goal?.name).toBe("School fees");
    expect((await mockApi.history()).payments).toHaveLength(1);
    expect((await mockApi.publicLink(slug)).payee_name).toBe("Amina");
  });
});
