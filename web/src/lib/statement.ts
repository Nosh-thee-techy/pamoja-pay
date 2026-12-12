export type StatementCategory = "needs" | "wants" | "savings" | "other";

export type StatementItem = {
  id: string;
  label: string;
  kes: bigint;
  category: StatementCategory;
};

const NEEDS = ["rent", "food", "airtime", "electric", "water", "fare", "matatu", "school"];
const WANTS = ["restaurant", "netflix", "clothes", "entertainment", "bundle"];
const SAVINGS = ["saving", "mshwari"];

export function categoryFor(label: string): StatementCategory {
  const text = label.toLowerCase();
  if (NEEDS.some((word) => text.includes(word))) return "needs";
  if (WANTS.some((word) => text.includes(word))) return "wants";
  if (SAVINGS.some((word) => text.includes(word))) return "savings";
  return "other";
}

// A best-effort read of statement text. If nothing looks like money, the
// caller asks the person to set the split themselves.
export function parseStatementText(text: string): StatementItem[] {
  return text
    .split(/\n+/)
    .map((line, index) => {
      const amount = line.match(/(\d{1,3}(?:,\d{3})*|\d+)\.\d{2}/);
      if (!amount?.[0]) return null;
      const kes = BigInt(amount[0].replace(/[,.]/g, "")) / 100n;
      const label = line.replace(amount[0], "").replace(/\s+/g, " ").trim() || "Payment";
      return { id: `line-${index}`, label, kes, category: categoryFor(label) };
    })
    .filter((item): item is StatementItem => item !== null);
}

export function totalsByCategory(items: StatementItem[]): Record<StatementCategory, bigint> {
  const totals: Record<StatementCategory, bigint> = { needs: 0n, wants: 0n, savings: 0n, other: 0n };
  for (const item of items) totals[item.category] += item.kes;
  return totals;
}

// Suggest a split from the shilling totals. Other is left out, and any empty
// result falls back to 50/30/20.
export function suggestSplit(items: StatementItem[]): { needs: number; wants: number; savings: number; reason: string } {
  const totals = totalsByCategory(items);
  const sum = totals.needs + totals.wants + totals.savings;
  if (sum <= 0n) {
    return {
      needs: 5000,
      wants: 3000,
      savings: 2000,
      reason: "A common start is 50% needs, 30% wants, 20% savings.",
    };
  }
  let needs = Math.round(Number((totals.needs * 10000n) / sum) / 500) * 500;
  let wants = Math.round(Number((totals.wants * 10000n) / sum) / 500) * 500;
  if (needs + wants > 10000) wants = Math.max(0, 10000 - needs);
  return {
    needs,
    wants,
    savings: 10000 - needs - wants,
    reason: "Based on the categories in the statement you opened on this device.",
  };
}
