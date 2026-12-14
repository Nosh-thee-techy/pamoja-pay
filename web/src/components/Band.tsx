import { House, ShoppingBag, Sprout } from "lucide-react";
import type { Bucket } from "../lib/split";
import { percentLabel } from "../lib/split";

const ORDER: Bucket[] = ["needs", "wants", "savings"];
const META: Record<Bucket, { label: string; Icon: typeof House }> = {
  needs: { label: "Needs", Icon: House },
  wants: { label: "Wants", Icon: ShoppingBag },
  savings: { label: "Savings", Icon: Sprout },
};

type Shares = { needs: number; wants: number; savings: number };

export function bucketWord(kind: Bucket): string {
  return META[kind].label;
}

// Colour is never the only cue: every bucket shows its icon and its word.
export function BucketTile({ kind }: { kind: Bucket }) {
  const Icon = META[kind].Icon;
  return (
    <span className={`tile t-${kind}`} aria-hidden="true">
      <Icon size={20} />
    </span>
  );
}

export function SplitLegend({ needs, wants, savings }: Shares) {
  const shares: Shares = { needs, wants, savings };
  return (
    <ul className="legend">
      {ORDER.map((kind) => {
        const Icon = META[kind].Icon;
        return (
          <li key={kind} className={`t-${kind}`}>
            <Icon aria-hidden="true" size={16} />
            {META[kind].label} <b>{percentLabel(shares[kind])}</b>
          </li>
        );
      })}
    </ul>
  );
}

// One payment parting into three. Each ribbon is as thick as its real share,
// so the picture and the numbers cannot disagree.
export function Band({
  needs,
  wants,
  savings,
  title = "How a payment splits",
}: Shares & { title?: string }) {
  const shares = [needs, wants, savings];
  const total = Math.max(1, needs + wants + savings);
  const thick = 84;
  const gap = 16;
  const pad = 4;
  const heights = shares.map((value) => (value <= 0 ? 0 : Math.max(3, (value / total) * thick)));
  const sum = heights.reduce((all, height) => all + height, 0);
  const shown = heights.filter((height) => height > 0).length;
  const spread = sum + gap * Math.max(0, shown - 1);
  const height = spread + pad * 2;
  const left = 12;
  const right = 308;
  const mid = (left + right) / 2;
  let from = pad + (spread - sum) / 2;
  let to = pad;
  return (
    <figure className="band-figure">
      <svg className="band" viewBox={`0 0 320 ${height}`} role="img" aria-label={title}>
        <title>{title}</title>
        <rect className="source" x="0" y={pad + (spread - sum) / 2} width={left} height={sum} rx="6" />
        {ORDER.map((kind, index) => {
          const size = heights[index] ?? 0;
          if (size === 0) return null;
          const a = from;
          const b = to;
          from += size;
          to += size + gap;
          return (
            <g key={kind} className={`t-${kind}`}>
              <path
                className="flow"
                d={`M${left} ${a} C${mid} ${a} ${mid} ${b} ${right} ${b} V${b + size} C${mid} ${b + size} ${mid} ${a + size} ${left} ${a + size} Z`}
              />
              <rect className="cap" x={right} y={b} width={320 - right} height={size} rx={Math.min(6, size / 2)} />
            </g>
          );
        })}
      </svg>
      <figcaption>
        <SplitLegend needs={needs} wants={wants} savings={savings} />
      </figcaption>
    </figure>
  );
}

// The compact form of the same picture, for screens where the split is context.
export function SplitBar({ needs, wants, savings }: Shares) {
  const shares: Shares = { needs, wants, savings };
  return (
    <div className="stack-s">
      <div
        className="splitbar"
        role="img"
        aria-label={`Needs ${percentLabel(needs)}, wants ${percentLabel(wants)}, savings ${percentLabel(savings)}`}
      >
        {ORDER.map((kind) =>
          shares[kind] > 0 ? <i key={kind} className={`t-${kind}`} style={{ flexGrow: shares[kind] }} /> : null,
        )}
      </div>
      <SplitLegend needs={needs} wants={wants} savings={savings} />
    </div>
  );
}
