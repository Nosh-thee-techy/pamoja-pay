// tUSD has 6 decimal places. 1 tUSD is 1_000_000 base units.
// The spec's worked example of 1000 is 1000 base units (0.001 tUSD), not
// 1,000 tokens. People type whole tUSD; the API always speaks base units.
// Integer maths only, so a display value cannot drift from the chain.

export const TUSD_BASE = 1_000_000n;
export const DEMO_KES_PER_TUSD = 130n;
export const FEE_BPS = 50;

export function formatTusd(base: bigint): string {
  const sign = base < 0n ? "-" : "";
  const abs = base < 0n ? -base : base;
  const whole = abs / TUSD_BASE;
  const frac6 = (abs % TUSD_BASE).toString().padStart(6, "0");
  let end = 6;
  while (end > 2 && frac6[end - 1] === "0") end -= 1;
  const grouped = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${sign}${grouped}.${frac6.slice(0, end)} tUSD`;
}

// Demo shillings under an amount. Floor, matching the API. Not a live rate.
export function demoKes(base: bigint): bigint {
  const sign = base < 0n ? -1n : 1n;
  const abs = base < 0n ? -base : base;
  return (sign * abs * DEMO_KES_PER_TUSD) / TUSD_BASE;
}

export function formatKes(shillings: bigint): string {
  const sign = shillings < 0n ? "-" : "";
  const grouped = (shillings < 0n ? -shillings : shillings)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${sign}${grouped}`;
}

// What a person typed. "1,000.50" is one thousand and a half tUSD.
// More than 6 decimal places is refused so we never round the chain amount.
export function parseTusd(input: string): bigint | null {
  const cleaned = input.replace(/,/g, "").trim();
  if (!/^\d+(\.\d{0,6})?$/.test(cleaned)) return null;
  const [whole, frac = ""] = cleaned.split(".");
  if (whole === undefined || whole.length > 15) return null;
  const fracPadded = `${frac}000000`.slice(0, 6);
  return BigInt(whole) * TUSD_BASE + BigInt(fracPadded);
}

export function tusdToInput(base: bigint): string {
  const whole = base / TUSD_BASE;
  const frac6 = (base % TUSD_BASE).toString().padStart(6, "0").replace(/0+$/, "");
  return frac6.length === 0 ? whole.toString() : `${whole}.${frac6}`;
}
