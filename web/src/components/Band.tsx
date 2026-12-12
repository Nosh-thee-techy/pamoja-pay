import { House, ShoppingBag, Sprout } from "lucide-react";
import type { Bucket } from "../lib/split";
import { percentLabel } from "../lib/split";

const META: Record<Bucket, { label: string; className: string; Icon: typeof House }> = {
  needs: { label: "Needs", className: "needs", Icon: House },
  wants: { label: "Wants", className: "wants", Icon: ShoppingBag },
  savings: { label: "Savings", className: "savings", Icon: Sprout },
};

// One thick stream that parts into three. Widths are the real percentages,
// so the picture and the numbers cannot disagree. Colour is never the only cue.
export function Band({
  needs,
  wants,
  savings,
  title = "How a payment splits",
}: {
  needs: number;
  wants: number;
  savings: number;
  title?: string;
}) {
  const total = Math.max(1, needs + wants + savings);
  const widths = [needs, wants, savings].map((value) => (value / total) * 210);
  const colors = ["var(--needs)", "var(--wants)", "var(--savings)"];
  const names = ["Needs", "Wants", "Savings"];
  let x = 78;
  return (
    <figure className="band-figure">
      <svg className="band" viewBox="0 0 320 72" role="img" aria-label={title}>
        <title>{title}</title>
        <rect x="8" y="28" width="62" height="16" rx="8" fill="currentColor" />
        {widths.map((width, index) => {
          const y = 4 + index * 22;
          const start = x;
          x += width;
          return (
            <g key={names[index]}>
              <path
                d={`M70 36 C 78 36, 78 ${y + 8}, ${start} ${y + 8}`}
                fill="none"
                stroke={colors[index]}
                strokeWidth="10"
                strokeLinecap="round"
              />
              <rect x={start} y={y} width={Math.max(width, 8)} height="16" rx="8" fill={colors[index]} />
            </g>
          );
        })}
      </svg>
      <figcaption>
        {names.map((name, index) => `${name} ${percentLabel([needs, wants, savings][index] ?? 0)}`).join(" · ")}
      </figcaption>
    </figure>
  );
}

export function BucketIcon({ kind }: { kind: Bucket }) {
  const meta = META[kind];
  const Icon = meta.Icon;
  return <Icon className={meta.className} aria-hidden="true" />;
}

export function bucketWord(kind: Bucket): string {
  return META[kind].label;
}
