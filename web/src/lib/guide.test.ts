import { expect, test } from "vitest";
import type { Dashboard, HistoryBody, Plan } from "../api/types";
import { screenFacts } from "./guide";

const dash: Dashboard = {
  available_now: "4200000000",
  locked: "18000000000",
  next_unlock: null,
  goal: { name: "New laptop", saved: "12000000000", target: "80000000000" },
  buckets: [
    { id: "n", kind: "needs", amount: "4200000000", unlock_at: null, status: "locked" },
    { id: "w", kind: "wants", amount: "1800000000", unlock_at: null, status: "locked" },
  ],
};

const plan: Plan = { needs_bps: 5000, wants_bps: 3000, savings_bps: 2000, rent_day: 5, onchain_ref: null };

const history: HistoryBody = {
  title: "Mshahara payment history",
  notice: "Not a credit score.",
  payments: [
    { date: "2026-06-02T09:00:00.000Z", payer: "Juma", amount: "8000000000", tx_hash: "aa" },
    { date: "2026-06-12T09:00:00.000Z", payer: "Studio North", amount: "25000000000", tx_hash: "bb" },
  ],
  months: [],
  distinct_payers: 2,
};

test("facts use the whole tUSD amounts already on the screen", () => {
  const text = screenFacts({ hidden: false, dashboard: dash, plan, history });
  expect(text).toContain("Available now 4200 tUSD.");
  expect(text).toContain("Locked 18000 tUSD.");
  expect(text).toContain("needs 4200 tUSD.");
  expect(text).toContain("Split needs 50 percent, wants 30 percent, savings 20 percent.");
  expect(text).toContain("Goal New laptop saved 12000 of 80000 tUSD.");
  expect(text.indexOf("Studio North")).toBeLessThan(text.indexOf("Juma"));
});

test("hidden amounts are left out", () => {
  expect(screenFacts({ hidden: true, dashboard: dash })).toBe(
    "Amounts are hidden. A payment splits into needs, wants and savings.",
  );
  expect(screenFacts({ hidden: true, dashboard: dash })).not.toContain("4200");
});

test("an empty screen says that nothing is loaded", () => {
  expect(screenFacts({ hidden: false })).toBe("No figures are loaded yet.");
});
