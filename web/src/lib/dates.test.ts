import { describe, expect, test } from "vitest";
import { barPercent, dayLabel, monthName, newestFirst } from "./dates";

describe("monthName", () => {
  test("a year and month reads as a named month", () => {
    expect(monthName("2026-06")).toBe("June 2026");
    expect(monthName("2026-12")).toBe("December 2026");
  });

  test("a value that is not a year and month is shown as it came", () => {
    expect(monthName("2026-13")).toBe("2026-13");
    expect(monthName("June")).toBe("June");
    expect(monthName("")).toBe("");
  });
});

describe("dayLabel", () => {
  test("a payment is dated by the day in the named time zone", () => {
    expect(dayLabel("2026-06-12T09:00:00.000Z", false, "UTC")).toBe("12 Jun");
    expect(dayLabel("2026-06-12T09:00:00.000Z", true, "UTC")).toBe("12 Jun 2026");
  });

  test("a late evening payment in UTC is already the next day in Nairobi", () => {
    expect(dayLabel("2026-06-12T23:59:00.000Z", false, "UTC")).toBe("12 Jun");
    expect(dayLabel("2026-06-12T23:59:00.000Z", false, "Africa/Nairobi")).toBe("13 Jun");
  });

  test("an unreadable date is shown as it came", () => {
    expect(dayLabel("soon")).toBe("soon");
  });
});

describe("newestFirst", () => {
  const june2 = { date: "2026-06-02T09:00:00.000Z", payer: "Juma" };
  const june12 = { date: "2026-06-12T09:00:00.000Z", payer: "Studio North" };
  const may30 = { date: "2026-05-30T09:00:00.000Z", payer: "Neema" };

  test("the latest payment leads, whichever order the list came in", () => {
    expect(newestFirst([june2, june12, may30]).map((item) => item.payer)).toEqual(["Studio North", "Juma", "Neema"]);
    expect(newestFirst([june12, june2, may30]).map((item) => item.payer)).toEqual(["Studio North", "Juma", "Neema"]);
  });

  test("the list it was given is left as it was", () => {
    const given = [may30, june12];
    newestFirst(given);
    expect(given).toEqual([may30, june12]);
  });
});

describe("barPercent", () => {
  test("a bar is a whole share of the longest one", () => {
    expect(barPercent(21_000_000_000n, 33_000_000_000n)).toBe(63);
    expect(barPercent(33_000_000_000n, 33_000_000_000n)).toBe(100);
    expect(barPercent(0n, 33_000_000_000n)).toBe(0);
  });

  test("a negative figure is drawn by its size", () => {
    expect(barPercent(-5n, 10n)).toBe(50);
  });

  test("a bar never passes the end and never divides by zero", () => {
    expect(barPercent(50n, 10n)).toBe(100);
    expect(barPercent(50n, 0n)).toBe(0);
  });
});
