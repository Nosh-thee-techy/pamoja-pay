import { describe, expect, it } from "vitest";
import { DEFAULT_SPLIT, splitAmount, stepSplit } from "./split";

describe("split", () => {
  it("matches the spec example of 1000 base units", () => {
    expect(splitAmount(1000n, DEFAULT_SPLIT)).toEqual({
      fee: 5n,
      needs: 500n,
      wants: 300n,
      savings: 200n,
      payerTotal: 1005n,
    });
  });

  it("keeps dust in savings", () => {
    const result = splitAmount(1n, { needs: 5000, wants: 3000, savings: 2000 });
    expect(result.needs + result.wants + result.savings).toBe(1n);
    expect(result.savings).toBe(1n);
  });

  it("steps by 5 percent and always totals 100", () => {
    const raised = stepSplit(DEFAULT_SPLIT, "needs", 1);
    expect(raised).toEqual({ needs: 5500, wants: 2500, savings: 2000 });
    expect(raised.needs + raised.wants + raised.savings).toBe(10000);
    const lowered = stepSplit(DEFAULT_SPLIT, "needs", -1);
    expect(lowered).toEqual({ needs: 4500, wants: 3000, savings: 2500 });
    expect(stepSplit({ needs: 0, wants: 0, savings: 10000 }, "savings", 1)).toEqual({
      needs: 0,
      wants: 0,
      savings: 10000,
    });
    expect(stepSplit({ needs: 0, wants: 5000, savings: 5000 }, "needs", -1)).toEqual({
      needs: 0,
      wants: 5000,
      savings: 5000,
    });
  });
});
