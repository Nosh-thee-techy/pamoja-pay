import { describe, expect, it } from "vitest";
import { opensIn, phaseFromStatus, phaseLabel, waitLabel } from "./flow";

describe("payment status", () => {
  it("does not call a payment done until the backend confirms it", () => {
    expect(phaseFromStatus(null)).toBe("sent");
    expect(phaseFromStatus("pending")).toBe("confirming");
    expect(phaseFromStatus("confirmed")).toBe("done");
    expect(phaseFromStatus("failed")).toBe("failed");
    expect(phaseLabel("done")).toBe("Done");
    expect(phaseLabel("confirming")).not.toBe("Done");
  });

  it("names the demo wait as 2 minutes and production as 48 hours", () => {
    expect(waitLabel(true)).toBe("2 minutes");
    expect(waitLabel(false)).toBe("48 hours");
  });

  it("says when rent money opens in days or minutes", () => {
    const now = new Date("2026-06-15T12:00:00.000Z");
    expect(opensIn("2026-06-20T12:00:00.000Z", now, "Rent money")).toBe("Rent money opens in 5 days");
    expect(opensIn("2026-06-15T12:06:00.000Z", now, "Rent money")).toBe("Rent money opens in 6 minutes");
    expect(opensIn("2026-06-15T11:00:00.000Z", now, "Rent money")).toBe("Rent money is open");
  });
});
