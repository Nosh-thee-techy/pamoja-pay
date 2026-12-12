import { Eye, EyeOff } from "lucide-react";
import { demoKes, formatKes, formatTusd } from "../lib/money";
import { amountInWords } from "../lib/words";

// Amounts are base units until the last moment. The eye hides the figure but
// leaves the bucket name, so a balance is never identified by colour alone.
export function Money({
  base,
  hidden = false,
  words = false,
  large = false,
}: {
  base: bigint;
  hidden?: boolean;
  words?: boolean;
  large?: boolean;
}) {
  const kes = demoKes(base);
  return (
    <div className="stack-s">
      <p className={large ? "amount" : "amount small"}>{hidden ? "••••" : formatTusd(base)}</p>
      <p className="kes">{hidden ? "Hidden" : `about KSh ${formatKes(kes)} (demo rate)`}</p>
      {words && !hidden ? <p className="words">{amountInWords(base)}</p> : null}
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
  const Icon = hidden ? Eye : EyeOff;
  return (
    <button type="button" className="icon-btn secondary btn" onClick={onToggle}>
      <Icon aria-hidden="true" size={18} />
      {hidden ? "Show amounts" : "Hide amounts"}
    </button>
  );
}
