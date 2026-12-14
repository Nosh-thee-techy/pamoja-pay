import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Sparkles, UserPlus, Users } from "lucide-react";
import { api } from "../api/client";
import { Money } from "../components/Money";
import { Frame } from "../components/Shell";
import { Avatar, Empty, Note, PageHead, Pill, Problem } from "../components/ui";
import { plainError } from "../lib/flow";
import { FEE_BPS } from "../lib/money";
import { useOnline, useProfile } from "../state/profile";
import { AccessExtras } from "../components/Access";

type Row = { workerId: string; name: string; amount: bigint; status: "draft" | "waiting" | "failed" | "skipped" };

const STATUS: Record<Row["status"], string> = {
  draft: "Draft",
  waiting: "Waiting for a signature",
  failed: "Failed",
  skipped: "Skipped",
};

function shortAddress(address: string): string {
  return address.length > 22 ? `${address.slice(0, 14)}…${address.slice(-6)}` : address;
}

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
  const team = workers.data ?? [];

  return (
    <Frame wide>
      <PageHead title="Pay your team">A draft is not a payment. You check every amount before you approve.</PageHead>
      <div className="cols stack">
        <section className="card">
          <div className="card-head">
            <h2>Your team</h2>
            <span className="meta">
              {team.length} {team.length === 1 ? "person" : "people"}
            </span>
          </div>
          {workers.isLoading ? <p className="muted">Loading your team…</p> : null}
          {!workers.isLoading && team.length === 0 ? (
            <Empty icon={<Users size={20} />}>No one saved yet.</Empty>
          ) : (
            <ul className="rows">
              {team.map((worker) => (
                <li key={worker.id} className="item">
                  <Avatar name={worker.name ?? "?"} />
                  <div>
                    <p className="item-title">{worker.name ?? "No name"}</p>
                    <p className="item-sub">{shortAddress(worker.address)}</p>
                  </div>
                  <span />
                </li>
              ))}
            </ul>
          )}
          <label className="field">
            Name
            <input value={workerId} onChange={(event) => setWorkerId(event.target.value)} />
            <span className="hint">Add them here before a draft can include them.</span>
          </label>
          <button
            type="button"
            className="btn secondary full"
            disabled={!online || workerId.trim().length === 0}
            onClick={() => {
              const name = workerId.trim();
              void api.addWorker(name).then(() => {
                setWorkerId("");
                return client.invalidateQueries({ queryKey: ["workers"] });
              });
            }}
          >
            <UserPlus aria-hidden="true" size={18} /> Add worker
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
        </section>

        <div className="stack">
          {review ? null : (
            <section className="card">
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
              <button type="button" className="btn full" disabled={!online} onClick={() => void ask()}>
                <Sparkles aria-hidden="true" size={18} /> Ask
              </button>
              {question ? <Note>{question}</Note> : null}
            </section>
          )}
          {rows.length > 0 && !review ? (
            <section className="card">
              <div className="card-head">
                <h2>Draft</h2>
                <Pill>Not sent</Pill>
              </div>
              <div className="table-wrap">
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
                            inputMode="numeric"
                            defaultValue={(row.amount / 1_000_000n).toString()}
                            onChange={(event) => {
                              const raw = event.target.value.replace(/[^\d]/g, "");
                              if (!/^\d+$/.test(raw)) return;
                              const whole = BigInt(raw) * 1_000_000n;
                              setRows((current) => current.map((item) => item.workerId === row.workerId ? { ...item, amount: whole } : item));
                            }}
                          />
                        </td>
                        <td>
                          {row.amount <= 0n ? <Pill tone="warn">Amount must be more than zero</Pill> : <Pill>Clear</Pill>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <button type="button" className="btn full" onClick={() => setReview(true)}>
                Review
              </button>
            </section>
          ) : null}
          {review ? (
            <section className="card">
              <div className="row">
                <button type="button" className="icon-btn" aria-label="Back to the draft" onClick={() => setReview(false)}>
                  <ArrowLeft aria-hidden="true" size={20} />
                </button>
                <h2>Review</h2>
              </div>
              <ul className="rows">
                {rows.map((row) => (
                  <li key={row.workerId} className="item">
                    <Avatar name={row.name} />
                    <div>
                      <p className="item-title">{row.name}</p>
                      <p className="item-sub">{STATUS[row.status]}</p>
                    </div>
                    <Money base={row.amount} align="end" />
                  </li>
                ))}
              </ul>
              <dl className="sum">
                {rows.map((row) => (
                  <div key={row.workerId}>
                    <dt>Fee for {row.name}, paid by you</dt>
                    <dd>
                      <Money base={feeFor(row.amount)} align="end" />
                    </dd>
                  </div>
                ))}
                <div>
                  <dt>Fee total</dt>
                  <dd>
                    <Money base={fee} words align="end" />
                  </dd>
                </div>
                <div className="total">
                  <dt>You pay</dt>
                  <dd>
                    <Money base={total} large words align="end" />
                  </dd>
                </div>
              </dl>
              <label className="field">
                PIN, once
                <input type="password" value={pin} onChange={(event) => setPin(event.target.value)} />
              </label>
              <div className="actions">
                <button type="button" className="btn full" disabled={!online} onClick={() => void approve()}>
                  Approve and pay
                </button>
                <button
                  type="button"
                  className="btn secondary full"
                  onClick={() => setRows((current) => current.map((row) => row.status === "failed" ? { ...row, status: "draft" } : row))}
                >
                  Retry failed rows
                </button>
              </div>
              <Note caution>
                Each person needs their own signature. This demo does not submit those payments, so successful rows are
                not marked paid.
              </Note>
            </section>
          ) : null}
          <Problem>{error}</Problem>
        </div>
      </div>
    </Frame>
  );
}
