import { useState } from "react";
import { Delete } from "lucide-react";
import { parseTusd, tusdToInput } from "../lib/money";
import { Problem } from "./ui";

const PRESETS = [500n, 1000n, 2500n, 5000n];
const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", ".", "0", "back"];

// Presets and the keypad both write whole tUSD. The stored value is base units.
export function AmountField({
  id,
  label,
  value,
  onChange,
  error,
}: {
  id: string;
  label: string;
  value: bigint | null;
  onChange: (next: bigint | null) => void;
  error?: string;
}) {
  const [text, setText] = useState(value === null ? "" : tusdToInput(value));
  function commit(next: string) {
    setText(next);
    onChange(next.trim() === "" ? null : parseTusd(next));
  }
  return (
    <div className="amount-entry">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        className="amount-input"
        inputMode="decimal"
        autoComplete="off"
        placeholder="0"
        value={text}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        onChange={(event) => commit(event.target.value)}
      />
      <div className="presets">
        {PRESETS.map((preset) => (
          <button
            key={preset.toString()}
            type="button"
            className="chip"
            aria-label={`${preset.toString()} tUSD`}
            onClick={() => commit(preset.toString())}
          >
            {preset.toLocaleString("en")}
          </button>
        ))}
      </div>
      <div className="keys">
        {KEYS.map((key) =>
          key === "back" ? (
            <button key={key} type="button" className="key" aria-label="Delete last digit" onClick={() => commit(text.slice(0, -1))}>
              <Delete aria-hidden="true" size={24} />
            </button>
          ) : (
            <button key={key} type="button" className="key" onClick={() => commit(`${text}${key}`)}>
              {key}
            </button>
          ),
        )}
      </div>
      <Problem id={`${id}-error`}>{error}</Problem>
    </div>
  );
}
