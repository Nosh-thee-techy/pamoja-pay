import { Eye, EyeOff } from "lucide-react";
import { demoKes, formatKes, formatTusd } from "../lib/money";
import { amountInWords } from "../lib/words";

// Amounts are base units until the last moment. The eye hides the figure but
// leaves the bucket name, so a balance is never identified by colour alone.
// The shilling line is a guide at a fixed demo rate; big figures say so here
// and every screen repeats it in its footnote.
export function Money({
  base,
  hidden = false,
  words = false,
  large = false,
  size,
  align = "start",
}: {
  base: bigint;
  hidden?: boolean;
  words?: boolean;
  large?: boolean;
  size?: "hero" | "lg" | "md";
  align?: "start" | "end";
}) {
  const scale = size ?? (large ? "lg" : "md");
  const text = formatTusd(base);
  const cut = text.lastIndexOf(" ");
  const kes = `≈ KSh ${formatKes(demoKes(base))}${scale === "md" ? "" : " at the demo rate"}`;
  return (
    <div className={`money ${scale}${align === "end" ? " end" : ""}`}>
      <p className="money-figure">
        {hidden ? (
          "••••"
        ) : (
          <>
            {text.slice(0, cut)}
            <span className="money-unit">{text.slice(cut)}</span>
          </>
        )}
      </p>
      <p className="money-kes">{hidden ? "Hidden" : kes}</p>
      {words && !hidden ? <p className="money-words">{amountInWords(base)}</p> : null}
    </div>
  );
}

export function HideBalances({
  hidden,
  onToggle,
}: {
  hidden: boolean;
  onToggle: () => void;
}) {
  const Icon = hidden ? EyeOff : Eye;
  const label = hidden ? "Show amounts" : "Hide amounts";
  return (
    <button type="button" className="icon-btn" aria-label={label} title={label} aria-pressed={hidden} onClick={onToggle}>
      <Icon aria-hidden="true" size={20} />
    </button>
  );
}
