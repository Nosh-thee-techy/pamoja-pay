import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../api/client";
import { Money } from "../components/Money";
import { Frame } from "../components/Shell";
import { plainError } from "../lib/flow";
import { FEE_BPS } from "../lib/money";
import { useOnline, useProfile } from "../state/profile";
import { AccessExtras } from "../components/Access";

type Row = { workerId: string; name: string; amount: bigint; status: "draft" | "waiting" | "failed" | "skipped" };

// The draft is not a payment. Approve asks the server for one sign item per
// worker and does not submit those transactions, because the scripts are not deployed.
export function Business() {
  const online = useOnline();
  const { profile } = useProfile();
  const client = useQueryClient();
  const workers = useQuery({ queryKey: ["workers"], queryFn: () => api.workers() });
  const [workerId, setWorkerId] = useState("");
  const [message, setMessage] = useState("");
  const [question, setQuestion] = useState("");
  const [rows, setRows] = useState<Row[]>([]);
  const [batch, setBatch] = useState<string | null>(null);
  const [review, setReview] = useState(false);
  const [pin, setPin] = useState("");
  const [error, setError] = useState("");

  async function ask() {
    setError("");
    setQuestion("");
    try {
      const draft = await api.draft(message);
      if ("question" in draft) {
        setQuestion(draft.question);
        setRows([]);
        return;
      }
      setBatch(draft.batch_id);
      setRows(
        draft.items.map((item) => ({
          workerId: item.worker_id,
          name: workers.data?.find((worker) => worker.id === item.worker_id)?.name ?? item.worker_id,
          amount: BigInt(item.amount),
          status: "draft",
        })),
      );
    } catch (cause) {
      setError(plainError(cause));
    }
  }

  async function approve() {
    if (!batch || pin.length < 6) {
      setError("Enter your PIN once. It stays on this device.");
      return;
    }
    setError("");
    try {
      await api.approve(batch);
      setRows((current) => current.map((row) => ({ ...row, status: "waiting" })));
    } catch (cause) {
      setError(plainError(cause));
      setRows((current) => current.map((row) => (row.status === "waiting" ? row : { ...row, status: "failed" })));
    }
  }

  const feeFor = (amount: bigint) => (amount * BigInt(FEE_BPS)) / 10000n;
  const fee = rows.reduce((sum, row) => sum + feeFor(row.amount), 0n);
  const total = rows.reduce((sum, row) => sum + row.amount, 0n) + fee;

  return (
    <Frame wide>
      <h1>Pay your team</h1>
      <label className="field">
        Account id from their Details
        <input value={workerId} onChange={(event) => setWorkerId(event.target.value)} />
      </label>
      <button
        type="button"
        className="btn secondary"
        disabled={!online}
        onClick={() => void api.addWorker(workerId).then(() => client.invalidateQueries({ queryKey: ["workers"] }))}
      >
        Add worker
      </button>
      <label className="field">
        Or a CSV with account id and tUSD amount
        <input
          type="file"
          accept=".csv,text/csv"
          aria-label="Team CSV"
          onChange={async (event) => {
            const file = event.target.files?.[0];
            if (!file) return;
            const text = await file.text();
            const ids = text.split(/\n/).slice(1).map((line) => line.split(",")[0]?.trim()).filter(Boolean) as string[];
            for (const id of ids) await api.addWorker(id);
            await client.invalidateQueries({ queryKey: ["workers"] });
          }}
        />
      </label>
      <h2>Who should be paid?</h2>
      <AccessExtras
        help={profile.help}
        step="business"
        text="Who should be paid? Say the names and amounts, then confirm the text before anything is drafted."
        onVoice={setMessage}
      />
      <label className="field">
        Describe the pay
        <textarea value={message} onChange={(event) => setMessage(event.target.value)} />
      </label>
      <button type="button" className="btn" disabled={!online} onClick={() => void ask()}>Ask</button>
      {question ? <p className="banner">{question}</p> : null}
      {rows.length > 0 && !review ? (
        <>
          <table className="table">
            <thead>
              <tr><th>Person</th><th>Amount</th><th>Flag</th></tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.workerId}>
                  <td>{row.name}</td>
                  <td>
                    <input
                      aria-label={`Amount for ${row.name}`}
                      defaultValue={(row.amount / 1_000_000n).toString()}
                      onChange={(event) => {
                      const raw = event.target.value.replace(/[^\d]/g, "");
                      if (!/^\d+$/.test(raw)) return;
                      const whole = BigInt(raw) * 1_000_000n;
                        setRows((current) => current.map((item) => item.workerId === row.workerId ? { ...item, amount: whole } : item));
                      }}
                    />
                  </td>
                  <td>{row.amount <= 0n ? "Amount must be more than zero" : "Clear"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <button type="button" className="btn" onClick={() => setReview(true)}>Review</button>
        </>
      ) : null}
      {review ? (
        <>
          {rows.map((row) => (
            <div key={row.workerId} className="stack-s">
              <p>{row.name} · {row.status}</p>
              <p>Fee, paid by you</p>
              <Money base={feeFor(row.amount)} />
            </div>
          ))}
          <p>Fee total</p>
          <Money base={fee} words />
          <p>You pay</p>
          <Money base={total} large words />
          <label className="field">
            PIN, once
            <input type="password" value={pin} onChange={(event) => setPin(event.target.value)} />
          </label>
          <button type="button" className="btn" disabled={!online} onClick={() => void approve()}>Approve and pay</button>
          <button
            type="button"
            className="btn secondary"
            onClick={() => setRows((current) => current.map((row) => row.status === "failed" ? { ...row, status: "draft" } : row))}
          >
            Retry failed rows
          </button>
          <p className="muted">Each person needs their own signature. This demo does not submit those payments, so successful rows are not marked paid.</p>
        </>
      ) : null}
      {error ? <p className="error">{error}</p> : null}
    </Frame>
  );
}
