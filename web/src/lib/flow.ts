// Done is reserved for a backend status of confirmed. A screen that is still
// waiting must not look finished, and closing the tab is safe because the
// server, not the browser, decides.

export type PayPhase = "sent" | "confirming" | "done" | "failed";

export function phaseFromStatus(status: "pending" | "confirmed" | "failed" | null): PayPhase {
  if (status === "confirmed") return "done";
  if (status === "failed") return "failed";
  if (status === "pending") return "confirming";
  return "sent";
}

export function phaseLabel(phase: PayPhase): string {
  if (phase === "sent") return "Sent";
  if (phase === "confirming") return "Confirming";
  if (phase === "done") return "Done";
  return "Not completed";
}

// Demo cooling-off is 2 minutes. Production is 48 hours. The button names the
// wait that is actually configured, so a demo does not promise two days.
export function waitLabel(demoTimers: boolean): string {
  return demoTimers ? "2 minutes" : "48 hours";
}

export function opensIn(whenIso: string, now: Date, label: string): string {
  const ms = new Date(whenIso).getTime() - now.getTime();
  if (Number.isNaN(ms)) return `${label} time is unavailable`;
  if (ms <= 0) return `${label} is open`;
  const minutes = Math.max(1, Math.round(ms / 60_000));
  if (minutes < 60) {
    return `${label} opens in ${minutes} ${minutes === 1 ? "minute" : "minutes"}`;
  }
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${label} opens in ${hours} ${hours === 1 ? "hour" : "hours"}`;
  const days = Math.round(hours / 24);
  return `${label} opens in ${days} ${days === 1 ? "day" : "days"}`;
}

export function plainError(error: unknown): string {
  const message = error instanceof Error ? error.message : "Something went wrong. Try again.";
  if (/insufficient|not enough|ada/i.test(message)) {
    return "Not enough test ADA for the network fee. Get demo funds.";
  }
  if (/reject|declin|cancel/i.test(message)) return "The wallet was closed before it signed.";
  if (/fetch|network|failed to fetch/i.test(message)) {
    return "We could not reach Mshahara. Check your connection and try again.";
  }
  return message;
}
