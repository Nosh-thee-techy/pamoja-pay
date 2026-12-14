// Dates as people say them. A value we cannot read is shown as it came, never
// replaced with a guess.

// "2026-06" reads as "June 2026".
export function monthName(month: string): string {
  const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(month);
  if (!match) return month;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, 1));
  return date.toLocaleDateString("en", { month: "long", year: "numeric", timeZone: "UTC" });
}

// "12 Jun", or "12 Jun 2026" when the year matters. The day is the viewer's
// own day unless a time zone is named.
export function dayLabel(iso: string, withYear = false, timeZone?: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    ...(withYear ? { year: "numeric" as const } : {}),
    ...(timeZone ? { timeZone } : {}),
  });
}

// Latest first, whatever order the list arrived in. The list given is not changed.
export function newestFirst<T extends { date: string }>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
}

// How far a figure reaches along a bar whose full length is `most`. Whole
// percent, never past the end, and nothing for a bar with no scale.
export function barPercent(value: bigint, most: bigint): number {
  const size = value < 0n ? -value : value;
  const top = most < 0n ? -most : most;
  if (top === 0n) return 0;
  const percent = Number((size * 100n) / top);
  return Math.min(100, percent);
}
