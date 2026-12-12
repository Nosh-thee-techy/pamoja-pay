import { useState } from "react";
import { parseTusd, tusdToInput } from "../lib/money";

const PRESETS = [500n, 1000n, 2500n, 5000n];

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
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        inputMode="decimal"
        autoComplete="off"
        value={text}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        onChange={(event) => commit(event.target.value)}
      />
      <div className="chips">
        {PRESETS.map((preset) => (
          <button
            key={preset.toString()}
            type="button"
            className="chip"
            onClick={() => commit(preset.toString())}
          >
            {preset.toString()} tUSD
          </button>
        ))}
      </div>
      <div className="keys" aria-hidden="false">
        {["1", "2", "3", "4", "5", "6", "7", "8", "9", ".", "0", "⌫"].map((key) => (
          <button
            key={key}
            type="button"
            className="key"
            onClick={() => {
              if (key === "⌫") commit(text.slice(0, -1));
              else commit(`${text}${key}`);
            }}
          >
            {key}
          </button>
        ))}
      </div>
      {error ? (
        <p id={`${id}-error`} className="error">
          {error}
        </p>
      ) : null}
    </div>
  );
}
