import { describe, expect, it } from "vitest";
import { demoKes, formatTusd, parseTusd } from "./money";
import { amountInWords } from "./words";

describe("tUSD display", () => {
  it("formats one thousand tokens with cents, not one thousand base units", () => {
    expect(formatTusd(1_000_000_000n)).toBe("1,000.00 tUSD");
    expect(formatTusd(1000n)).toBe("0.001 tUSD");
    expect(formatTusd(1_500_000n)).toBe("1.50 tUSD");
    expect(formatTusd(5n)).toBe("0.000005 tUSD");
  });

  it("parses a typed amount into base units without floats", () => {
    expect(parseTusd("1,000")).toBe(1_000_000_000n);
    expect(parseTusd("0.001")).toBe(1000n);
    expect(parseTusd("1.5")).toBe(1_500_000n);
    expect(parseTusd("1.1234567")).toBeNull();
    expect(parseTusd("")).toBeNull();
  });

  it("uses the demo rate of 130 shillings per tUSD, rounded down", () => {
    expect(demoKes(1_000_000_000n)).toBe(130_000n);
    expect(demoKes(1000n)).toBe(0n);
  });

  it("writes an amount that is about to be approved", () => {
    expect(amountInWords(1_000_000_000n)).toBe("one thousand tUSD");
    expect(amountInWords(1000n)).toBe("zero tUSD and one thousand of one million");
  });
});
