// Turns "Pay Juma 5000 and Neema 3000" into names and whole tUSD amounts.
// The caller decides who is actually on the team. This only reads the sentence.

export type PayLine = { name: string; amount: string };

const SKIPPED = new Set([
  "pay",
  "and",
  "the",
  "to",
  "for",
  "a",
  "an",
  "tusd",
  "please",
  "send",
  "give",
  "of",
  "her",
  "him",
  "them",
  "each",
]);

export function readPayLines(message: string): PayLine[] {
  const tokens = message.trim().split(/\s+/).filter(Boolean);
  const lines: PayLine[] = [];
  let name: string[] = [];
  for (const token of tokens) {
    const numeric = token.replace(/,/g, "");
    if (/^\d+(?:\.\d+)?$/.test(numeric)) {
      const label = name.filter((word) => !SKIPPED.has(word.toLowerCase())).join(" ");
      if (label.length > 0) lines.push({ name: label, amount: numeric });
      name = [];
      continue;
    }
    const word = token.replace(/[^A-Za-z'’.-]/g, "");
    if (word.length > 0) name.push(word);
  }
  return lines;
}
