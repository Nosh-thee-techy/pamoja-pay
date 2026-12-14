import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { Lock, LockOpen, Minus, Plus } from "lucide-react";
import { api } from "../api/client";
import { AccessExtras } from "../components/Access";
import { Band, BucketTile, bucketWord } from "../components/Band";
import { Money } from "../components/Money";
import { Note, Option, Problem, Tile, Wizard } from "../components/ui";
import { parseTusd } from "../lib/money";
import { plainError } from "../lib/flow";
import { DEFAULT_SPLIT, percentLabel, splitAmount, stepSplit, type Bucket, type SplitBps } from "../lib/split";
import {
  parseStatementText,
  suggestSplit,
  totalsByCategory,
  type StatementCategory,
  type StatementItem,
} from "../lib/statement";
import { useOnline, useProfile } from "../state/profile";

const INCOMES = ["Salary", "Clients", "Market sales", "Family", "Other"];
const STEPS = 7;

type Draft = {
  income: string;
  items: StatementItem[];
  split: SplitBps;
  reason: string;
  rentDay: number;
  goalName: string;
  goalAmount: string;
  goalDate: string;
  mode: "flexible" | "locked";
  penaltyPercent: number;
  penaltyAddress: string;
};

const START: Draft = {
  income: "Clients",
  items: [],
  split: DEFAULT_SPLIT,
  reason: "A common start is 50% needs, 30% wants, 20% savings.",
  rentDay: 5,
  goalName: "",
  goalAmount: "",
  goalDate: "",
  mode: "flexible",
  penaltyPercent: 5,
  penaltyAddress: "",
};

async function readPdf(file: File, password: string): Promise<string> {
  const pdfjs = await import("pdfjs-dist");
  const task = pdfjs.getDocument({ data: await file.arrayBuffer(), password });
  const doc = await task.promise;
  const pages: string[] = [];
  for (let pageNumber = 1; pageNumber <= doc.numPages; pageNumber += 1) {
    const page = await doc.getPage(pageNumber);
    const content = await page.getTextContent();
    pages.push(content.items.map((item) => ("str" in item ? item.str : "")).join(" "));
  }
  return pages.join("\n");
}

// Answers stay in this component when the person goes back. Only the plan and
// the goal are sent, and a statement sends category totals, never the file.
export function Onboard() {
  const [step, setStep] = useState(0);
  const [draft, setDraft] = useState<Draft>(START);
  const [password, setPassword] = useState("");
  const [readError, setReadError] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const { profile } = useProfile();
  const online = useOnline();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const example = splitAmount(1_000_000_000n, draft.split);

  function setSplit(key: Bucket, direction: 1 | -1) {
    setDraft((current) => ({ ...current, split: stepSplit(current.split, key, direction) }));
  }

  async function onFile(file: File | undefined) {
    if (!file) return;
    setReadError("");
    try {
      const text = await readPdf(file, password);
      const items = parseStatementText(text);
      if (items.length === 0) {
        setReadError("We couldn't read this file. Set your split yourself.");
        return;
      }
      const suggestion = suggestSplit(items);
      setDraft((current) => ({
        ...current,
        items,
        split: { needs: suggestion.needs, wants: suggestion.wants, savings: suggestion.savings },
        reason: suggestion.reason,
      }));
    } catch {
      setReadError("We couldn't read this file. Set your split yourself.");
    }
  }

  async function save() {
    setBusy(true);
    setError("");
    try {
      const amount = parseTusd(draft.goalAmount);
      if (!amount || amount <= 0n) throw new Error("Enter a savings amount greater than zero.");
      if (draft.mode === "locked" && draft.penaltyAddress.trim().length < 8) {
        throw new Error("Paste the wallet that should receive the penalty.");
      }
      const saved = await api.savePlan({
        needs_bps: draft.split.needs,
        wants_bps: draft.split.wants,
        savings_bps: draft.split.savings,
        rent_day: draft.rentDay,
      });
      await api.createGoal({
        name: draft.goalName,
        target_amount: amount.toString(),
        unlock_at: draft.goalDate ? new Date(draft.goalDate).toISOString() : null,
        mode: draft.mode,
        penalty_address: draft.mode === "locked" ? draft.penaltyAddress.trim() : null,
        penalty_bps: draft.mode === "locked" ? draft.penaltyPercent * 100 : null,
        is_current: true,
      });
      const totals = totalsByCategory(draft.items);
      if (draft.items.length > 0) {
        const month = new Date().toISOString().slice(0, 7);
        await api.saveTotals(
          month,
          (Object.keys(totals) as StatementCategory[]).map((category) => ({
            category,
            amount: ((totals[category] * 1_000_000n) / 130n).toString(),
          })),
        );
      }
      queryClient.setQueryData(["plan"], saved);
      navigate("/home");
    } catch (cause) {
      setError(plainError(cause));
    } finally {
      setBusy(false);
    }
  }

  const footer =
    step < 6 ? (
      <button
        type="button"
        className="btn full"
        onClick={() => {
          if (step === 3 && (draft.rentDay < 1 || draft.rentDay > 28)) return;
          if (step === 4 && draft.goalName.trim().length < 1) return;
          setStep((value) => value + 1);
        }}
      >
        Continue
      </button>
    ) : (
      <button type="button" className="btn full" disabled={!online || busy} onClick={() => void save()}>
        {busy ? "Saving" : "Save my plan"}
      </button>
    );

  return (
    <Wizard step={step} total={STEPS} onBack={step > 0 ? () => setStep((value) => value - 1) : undefined} footer={footer}>
      <AccessExtras help={profile.help} step={`plan-${step}`} text="Set up your plan." />
      {step === 0 ? (
        <>
          <h1>How does money reach you?</h1>
          <div className="chips">
            {INCOMES.map((income) => (
              <button
                key={income}
                type="button"
                className="chip"
                aria-pressed={draft.income === income}
                onClick={() => setDraft({ ...draft, income })}
              >
                {income}
              </button>
            ))}
          </div>
        </>
      ) : null}
      {step === 1 ? (
        <>
          <div className="stack-s">
            <h1>Upload your M-Pesa statement</h1>
            <p className="lead">Optional. The file stays on this phone. We only keep the category totals.</p>
          </div>
          <label className="field">
            Statement password, if it has one
            <input type="password" value={password} onChange={(event) => setPassword(event.target.value)} />
          </label>
          <input
            type="file"
            accept="application/pdf"
            aria-label="M-Pesa statement"
            onChange={(event) => void onFile(event.target.files?.[0])}
          />
          {readError ? <Note caution>{readError}</Note> : null}
          {draft.items.length > 0 ? (
            <div className="card">
              <h2>What we read</h2>
              {draft.items.slice(0, 8).map((item) => (
                <label key={item.id} className="field">
                  {item.label} · KSh {item.kes.toString()}
                  <select
                    value={item.category}
                    onChange={(event) =>
                      setDraft({
                        ...draft,
                        items: draft.items.map((row) =>
                          row.id === item.id ? { ...row, category: event.target.value as StatementCategory } : row,
                        ),
                      })
                    }
                  >
                    <option value="needs">Needs</option>
                    <option value="wants">Wants</option>
                    <option value="savings">Savings</option>
                    <option value="other">Other</option>
                  </select>
                </label>
              ))}
            </div>
          ) : null}
        </>
      ) : null}
      {step === 2 ? (
        <>
          <div className="stack-s">
            <h1>Set your split</h1>
            <p className="lead">{draft.reason}</p>
          </div>
          <div className="card">
            <Band needs={draft.split.needs} wants={draft.split.wants} savings={draft.split.savings} />
            <div className="rows">
              {(["needs", "wants", "savings"] as const).map((key) => (
                <div key={key} className="stepper">
                  <BucketTile kind={key} />
                  <p className="item-title">{bucketWord(key)}</p>
                  <div className="stepper-ctl">
                    <button type="button" className="round-btn" onClick={() => setSplit(key, -1)} aria-label={`Less ${key}`}>
                      <Minus aria-hidden="true" size={18} />
                    </button>
                    <output className="num" aria-label={`${key} ${percentLabel(draft.split[key])}`}>
                      {percentLabel(draft.split[key])}
                    </output>
                    <button type="button" className="round-btn" onClick={() => setSplit(key, 1)} aria-label={`More ${key}`}>
                      <Plus aria-hidden="true" size={18} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
          <div className="card">
            <h2>Example on 1,000 tUSD</h2>
            <ul className="rows">
              {(["needs", "wants", "savings"] as const).map((key) => (
                <li key={key} className="item">
                  <BucketTile kind={key} />
                  <p className="item-title">{bucketWord(key)}</p>
                  <Money base={example[key]} align="end" />
                </li>
              ))}
            </ul>
          </div>
        </>
      ) : null}
      {step === 3 ? (
        <>
          <h1>Which day is rent day?</h1>
          <label className="field">
            Day of the month
            <input
              inputMode="numeric"
              min={1}
              max={28}
              value={draft.rentDay}
              onChange={(event) => setDraft({ ...draft, rentDay: Number(event.target.value) })}
            />
            <span className="hint">From 1 to 28.</span>
          </label>
        </>
      ) : null}
      {step === 4 ? (
        <>
          <h1>What are you saving for?</h1>
          <label className="field">
            Name
            <input value={draft.goalName} onChange={(event) => setDraft({ ...draft, goalName: event.target.value })} />
          </label>
          <label className="field">
            Amount in tUSD
            <input
              inputMode="decimal"
              value={draft.goalAmount}
              onChange={(event) => setDraft({ ...draft, goalAmount: event.target.value })}
            />
          </label>
          <label className="field">
            Date
            <input type="date" value={draft.goalDate} onChange={(event) => setDraft({ ...draft, goalDate: event.target.value })} />
          </label>
        </>
      ) : null}
      {step === 5 ? (
        <>
          <h1>How should savings behave?</h1>
          <div className="stack-s">
            <Option
              icon={<Tile><LockOpen size={20} /></Tile>}
              title="Flexible"
              sub="Take it any time"
              pressed={draft.mode === "flexible"}
              onSelect={() => setDraft({ ...draft, mode: "flexible" })}
            />
            <Option
              icon={<Tile><Lock size={20} /></Tile>}
              title="Locked"
              sub="Breaking it takes a wait and a penalty"
              pressed={draft.mode === "locked"}
              onSelect={() => setDraft({ ...draft, mode: "locked" })}
            />
          </div>
          {draft.mode === "locked" ? (
            <div className="card">
              <label className="field">
                Penalty percent, from 1 to 20
                <input
                  inputMode="numeric"
                  value={draft.penaltyPercent}
                  onChange={(event) => setDraft({ ...draft, penaltyPercent: Number(event.target.value) })}
                />
              </label>
              <label className="field">
                Who receives the penalty
                <input
                  value={draft.penaltyAddress}
                  onChange={(event) => setDraft({ ...draft, penaltyAddress: event.target.value })}
                />
                <span className="hint">Not your own wallet. Scan a QR if your browser can, or paste the address.</span>
              </label>
            </div>
          ) : null}
        </>
      ) : null}
      {step === 6 ? (
        <>
          <h1>Review your plan</h1>
          <div className="card">
            <Band needs={draft.split.needs} wants={draft.split.wants} savings={draft.split.savings} />
            <dl className="sum">
              <div>
                <dt>Money reaches you by</dt>
                <dd>{draft.income}</dd>
              </div>
              <div>
                <dt>Rent day</dt>
                <dd>{draft.rentDay}</dd>
              </div>
              <div>
                <dt>Goal</dt>
                <dd>
                  {draft.goalName || "not named"} for {draft.goalAmount || "0"} tUSD
                </dd>
              </div>
              <div>
                <dt>Savings</dt>
                <dd>{draft.mode === "flexible" ? "Flexible" : `Locked, penalty ${draft.penaltyPercent}%`}</dd>
              </div>
            </dl>
          </div>
          <Problem>{error}</Problem>
        </>
      ) : null}
    </Wizard>
  );
}
