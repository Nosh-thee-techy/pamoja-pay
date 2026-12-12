// The only place payment maths lives. Validators, the quote, and the confirmer
// all have to agree with this function. Integer division matches Aiken's `/`.

export type SplitInput = {
  amount: bigint;
  needsBps: number;
  wantsBps: number;
  savingsBps: number;
  feeBps: number;
};

export type SplitResult = {
  fee: bigint;
  needs: bigint;
  wants: bigint;
  savings: bigint;
  payerTotal: bigint;
};

export class SplitError extends Error {}

export function splitAmount(input: SplitInput): SplitResult {
  if (input.amount <= 0n) {
    throw new SplitError("amount must be greater than 0");
  }
  if (input.needsBps + input.wantsBps + input.savingsBps !== 10000) {
    throw new SplitError("percentages must total 10000");
  }
  // A fee outside 0..100 would exceed the 1% cap the validator enforces.
  if (!Number.isInteger(input.feeBps) || input.feeBps < 0 || input.feeBps > 100) {
    throw new SplitError("fee_bps must be from 0 to 100");
  }
  const fee = (input.amount * BigInt(input.feeBps)) / 10000n;
  const needs = (input.amount * BigInt(input.needsBps)) / 10000n;
  const wants = (input.amount * BigInt(input.wantsBps)) / 10000n;
  // Remainder stays in savings, so the three buckets add back to amount.
  const savings = input.amount - needs - wants;
  return {
    fee,
    needs,
    wants,
    savings,
    payerTotal: input.amount + fee,
  };
}
