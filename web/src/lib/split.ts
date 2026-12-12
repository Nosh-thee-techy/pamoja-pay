// Same integer split as the validators and the API. Savings keeps the remainder
// so the three buckets add back to the amount. The fee is paid on top.

import { FEE_BPS } from "./money";

export type Bucket = "needs" | "wants" | "savings";

export type SplitBps = {
  needs: number;
  wants: number;
  savings: number;
};

export type SplitResult = {
  fee: bigint;
  needs: bigint;
  wants: bigint;
  savings: bigint;
  payerTotal: bigint;
};

export const STEP_BPS = 500;
export const DEFAULT_SPLIT: SplitBps = { needs: 5000, wants: 3000, savings: 2000 };

export function splitAmount(amount: bigint, bps: SplitBps, feeBps = FEE_BPS): SplitResult {
  if (amount <= 0n) throw new Error("amount must be greater than 0");
  if (bps.needs + bps.wants + bps.savings !== 10000) {
    throw new Error("percentages must total 10000");
  }
  if (!Number.isInteger(feeBps) || feeBps < 0 || feeBps > 100) {
    throw new Error("fee_bps must be from 0 to 100");
  }
  const fee = (amount * BigInt(feeBps)) / 10000n;
  const needs = (amount * BigInt(bps.needs)) / 10000n;
  const wants = (amount * BigInt(bps.wants)) / 10000n;
  const savings = amount - needs - wants;
  return { fee, needs, wants, savings, payerTotal: amount + fee };
}

// Steppers move 5% at a time and always land on 100%. Raising one bucket
// takes from wants, then savings, then needs. Lowering one gives the share
// to savings, which is where the chain already keeps rounding dust.
export function stepSplit(current: SplitBps, key: Bucket, direction: 1 | -1): SplitBps {
  const next: SplitBps = { ...current };
  if (direction === -1) {
    if (next[key] < STEP_BPS) return current;
    next[key] -= STEP_BPS;
    const sink: Bucket = key === "savings" ? "wants" : "savings";
    next[sink] += STEP_BPS;
    return next;
  }
  if (next[key] > 10000 - STEP_BPS) return current;
  const donors: Bucket[] = (["wants", "savings", "needs"] as const).filter((name) => name !== key);
  let need = STEP_BPS;
  const draft: SplitBps = { ...next, [key]: next[key] + STEP_BPS };
  for (const donor of donors) {
    const take = Math.min(need, draft[donor]);
    draft[donor] -= take;
    need -= take;
  }
  if (need !== 0) return current;
  if (draft.needs + draft.wants + draft.savings !== 10000) return current;
  return draft;
}

export function percentLabel(bps: number): string {
  return `${bps / 100}%`;
}
