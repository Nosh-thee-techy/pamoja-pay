import { describe, expect, test } from "vitest";
import { nextRentMidnight, unlockDates } from "../src/services/clock.js";
import { splitAmount, SplitError } from "../src/services/split.js";

const defaults = { needsBps: 5000, wantsBps: 3000, savingsBps: 2000, feeBps: 50 };

test("1000 base units splits into 500, 300, 200 and a fee of 5", () => {
  expect(splitAmount({ amount: 1000n, ...defaults })).toEqual({
    fee: 5n,
    needs: 500n,
    wants: 300n,
    savings: 200n,
    payerTotal: 1005n,
  });
});

test("a remainder stays in savings", () => {
  const split = splitAmount({ amount: 10n, needsBps: 3333, wantsBps: 3333, savingsBps: 3334, feeBps: 50 });
  expect(split.needs + split.wants + split.savings).toBe(10n);
  expect(split.savings).toBe(10n - split.needs - split.wants);
});

test("1 base unit is entirely savings when the other shares round to zero", () => {
  expect(splitAmount({ amount: 1n, ...defaults })).toMatchObject({
    fee: 0n,
    needs: 0n,
    wants: 0n,
    savings: 1n,
    payerTotal: 1n,
  });
});

test("a very large amount stays exact", () => {
  const amount = 10n ** 30n + 7n;
  const split = splitAmount({ amount, ...defaults });
  expect(split.needs + split.wants + split.savings).toBe(amount);
  expect(split.payerTotal).toBe(amount + split.fee);
});

test("percentages that do not total 10000 are rejected", () => {
  expect(() => splitAmount({ amount: 1000n, ...defaults, savingsBps: 1000 })).toThrow(SplitError);
});

describe("unlock dates", () => {
  const now = new Date("2026-06-15T12:00:00.000Z");

  test("demo needs ends one minute after a start five minutes from now", () => {
    const dates = unlockDates(now, "demo", 1, null);
    expect(dates.needs.toISOString()).toBe("2026-06-15T12:06:00.000Z");
    expect(dates.wants.toISOString()).toBe("2026-06-15T12:10:00.000Z");
    expect(dates.savings?.toISOString()).toBe("2026-06-15T12:30:00.000Z");
  });

  test("production rent is the next Nairobi midnight of rent_day", () => {
    // 15:00 Nairobi on the 15th. Rent day 20 is still this month.
    const start = nextRentMidnight(now, 20);
    expect(start.toISOString()).toBe("2026-06-19T21:00:00.000Z");
    const dates = unlockDates(now, "production", 20, new Date("2026-12-01T00:00:00.000Z"));
    expect(dates.needs.toISOString()).toBe("2026-06-19T21:01:00.000Z");
    expect(dates.savings?.toISOString()).toBe("2026-12-01T00:00:00.000Z");
  });
});
