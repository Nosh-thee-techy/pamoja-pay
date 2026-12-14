import type { Dashboard, Goal, HistoryBody, Plan } from "../api/types";
import { newestFirst } from "./dates";

const TUSD = 1_000_000n;

// Whole tUSD when the figure divides cleanly, otherwise the base units unchanged.
// Either way the digits are exactly the stored amount, with no rounding.
function figure(base: string): string {
  const value = BigInt(base);
  return value % TUSD === 0n ? (value / TUSD).toString() : value.toString();
}

export type ScreenFigures = {
  hidden: boolean;
  dashboard?: Dashboard | null;
  plan?: Plan | null;
  goals?: Goal[] | null;
  history?: HistoryBody | null;
};

/**
 * The words and numbers already on the screen, written so a later check can
 * tell an invented figure from a real one. Hidden amounts are left out.
 */
export function screenFacts(screen: ScreenFigures): string {
  if (screen.hidden) return "Amounts are hidden. A payment splits into needs, wants and savings.";
  const lines: string[] = [];
  const dash = screen.dashboard;
  if (dash) {
    lines.push(`Available now ${figure(dash.available_now)} tUSD.`);
    lines.push(`Locked ${figure(dash.locked)} tUSD.`);
    for (const bucket of dash.buckets) {
      lines.push(`${bucket.kind} ${figure(bucket.amount)} tUSD.`);
    }
    if (dash.goal) {
      const name = dash.goal.name ?? "Savings goal";
      lines.push(`Goal ${name} saved ${figure(dash.goal.saved)} of ${figure(dash.goal.target)} tUSD.`);
    }
  }
  if (screen.plan) {
    lines.push(
      `Split needs ${screen.plan.needs_bps / 100} percent, wants ${screen.plan.wants_bps / 100} percent, savings ${screen.plan.savings_bps / 100} percent.`,
    );
  }
  const goal = screen.goals?.find((item) => item.is_current) ?? screen.goals?.[0];
  if (goal && !dash?.goal) {
    lines.push(`Goal ${goal.name} target ${figure(goal.target_amount)} tUSD. It is ${goal.mode}.`);
  }
  const payments = newestFirst(screen.history?.payments ?? []).slice(0, 3);
  for (const payment of payments) {
    lines.push(`Payment from ${payment.payer} ${figure(payment.amount)} tUSD.`);
  }
  const text = lines.join(" ");
  if (text.trim() === "") return "No figures are loaded yet.";
  if (text.length <= 1500) return text;
  // Cut on a sentence so a figure is never sliced into a different number.
  const cut = text.slice(0, 1500);
  const end = cut.lastIndexOf(".");
  return end > 0 ? cut.slice(0, end + 1) : "No figures are loaded yet.";
}
