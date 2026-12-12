// Words sit under an amount someone is about to approve, so a mis-read digit
// is caught before the payment. British-style "and" is avoided; the phrase is
// the whole tokens plus any leftover millionths.

const ONES = [
  "zero",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
  "eleven",
  "twelve",
  "thirteen",
  "fourteen",
  "fifteen",
  "sixteen",
  "seventeen",
  "eighteen",
  "nineteen",
];

const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];

function underThousand(n: number): string {
  if (n < 20) return ONES[n] ?? "zero";
  if (n < 100) {
    const ten = TENS[Math.floor(n / 10)] ?? "";
    const one = n % 10;
    return one === 0 ? ten : `${ten}-${ONES[one]}`;
  }
  const hundreds = `${ONES[Math.floor(n / 100)]} hundred`;
  const rest = n % 100;
  return rest === 0 ? hundreds : `${hundreds} ${underThousand(rest)}`;
}

export function spell(value: bigint): string {
  if (value < 0n) return `minus ${spell(-value)}`;
  if (value < 1000n) return underThousand(Number(value));
  const scales: Array<[bigint, string]> = [
    [1_000_000_000_000n, "trillion"],
    [1_000_000_000n, "billion"],
    [1_000_000n, "million"],
    [1000n, "thousand"],
  ];
  for (const [scale, name] of scales) {
    if (value >= scale) {
      const count = value / scale;
      const rest = value % scale;
      const head = `${spell(count)} ${name}`;
      return rest === 0n ? head : `${head} ${spell(rest)}`;
    }
  }
  return underThousand(Number(value));
}

export function amountInWords(base: bigint): string {
  const abs = base < 0n ? -base : base;
  const whole = abs / 1_000_000n;
  const frac = abs % 1_000_000n;
  const sign = base < 0n ? "minus " : "";
  if (frac === 0n) return `${sign}${spell(whole)} tUSD`;
  return `${sign}${spell(whole)} tUSD and ${spell(frac)} of one million`;
}
