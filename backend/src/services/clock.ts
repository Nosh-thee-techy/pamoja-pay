// Unlock times shown on a quote. Demo values match spec/mshahara.md so a
// judge can finish a payment in one sitting. Production uses the rent day and
// the goal's own unlock time. Africa/Nairobi is UTC+3 and has no daylight saving.

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const NAIROBI_OFFSET = 3 * 60 * MINUTE;

export type UnlockDates = {
  needs: Date;
  wants: Date;
  savings: Date | null;
};

export function unlockDates(
  now: Date,
  clock: "demo" | "production",
  rentDay: number,
  goalUnlock: Date | null,
): UnlockDates {
  if (clock === "demo") {
    const needsStart = new Date(now.getTime() + 5 * MINUTE);
    return {
      needs: new Date(needsStart.getTime() + MINUTE),
      wants: new Date(now.getTime() + 10 * MINUTE),
      savings: new Date(now.getTime() + 30 * MINUTE),
    };
  }
  const needsStart = nextRentMidnight(now, rentDay);
  return {
    needs: new Date(needsStart.getTime() + MINUTE),
    wants: new Date(now.getTime() + 28 * DAY),
    savings: goalUnlock,
  };
}

// The next rent_day at 00:00 in Nairobi, strictly after `now`.
export function nextRentMidnight(now: Date, rentDay: number): Date {
  const local = new Date(now.getTime() + NAIROBI_OFFSET);
  let year = local.getUTCFullYear();
  let month = local.getUTCMonth();
  const today = local.getUTCDate();
  const minutes = local.getUTCHours() * 60 + local.getUTCMinutes();
  // On the rent day itself, midnight has already passed, so the next one is
  // next month. A later day in the month still waits for this month.
  if (today > rentDay || (today === rentDay && minutes > 0)) {
    month += 1;
  }
  if (month > 11) {
    month = 0;
    year += 1;
  }
  return new Date(Date.UTC(year, month, rentDay) - NAIROBI_OFFSET);
}

export function nairobiMonth(when: Date): string {
  const local = new Date(when.getTime() + NAIROBI_OFFSET);
  const month = String(local.getUTCMonth() + 1).padStart(2, "0");
  return `${local.getUTCFullYear()}-${month}`;
}
