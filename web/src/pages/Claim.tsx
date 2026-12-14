import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Clock } from "lucide-react";
import { api } from "../api/client";
import { BucketTile, bucketWord } from "../components/Band";
import { Money } from "../components/Money";
import { Frame } from "../components/Shell";
import { Empty, Note, PageHead, Problem } from "../components/ui";
import { plainError } from "../lib/flow";
import { useOnline, useProfile } from "../state/profile";

// Claim lists what is already open. The simulated M-Pesa send is labeled and
// does not pretend a chain withdrawal happened.
export function Claim() {
  const { profile } = useProfile();
  const online = useOnline();
  const client = useQueryClient();
  const dash = useQuery({ queryKey: ["dashboard"], queryFn: () => api.dashboard() });
  const [pin, setPin] = useState("");
  const [chosen, setChosen] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [done, setDone] = useState("");
  const [error, setError] = useState("");
  const open = (dash.data?.buckets ?? []).filter((bucket) => {
    if (bucket.status === "withdrawn") return false;
    if (!bucket.unlock_at) return true;
    return new Date(bucket.unlock_at).getTime() <= Date.now();
  });

  async function send() {
    if (!chosen) return;
    setError("");
    try {
      if (pin.length < 6) throw new Error("Enter the PIN that opens this wallet.");
      await api.syncBucket(chosen);
      await client.invalidateQueries({ queryKey: ["dashboard"] });
      setDone("Send to M-Pesa is simulated. Simulated shillings. Not an M-Pesa payment and not real money.");
    } catch (cause) {
      setError(plainError(cause));
    }
  }

  return (
    <Frame>
      <PageHead title="Claim">
        A small network fee in test ADA is paid on top. It is not taken from this amount.
      </PageHead>
      {dash.isLoading ? <p className="muted">Loading what you can take…</p> : null}
      {!dash.isLoading && open.length === 0 ? (
        <section className="card">
          <Empty icon={<Clock size={20} />}>Nothing is open yet.</Empty>
        </section>
      ) : null}
      {open.length > 0 ? (
        <section className="stack-s">
          <h2>What is open</h2>
          {open.map((bucket) => (
            <button
              key={bucket.id}
              type="button"
              className="option"
              aria-pressed={chosen === bucket.id}
              onClick={() => setChosen(bucket.id)}
            >
              <BucketTile kind={bucket.kind} />
              <span>
                <span className="option-title">{bucketWord(bucket.kind)}</span>
                <Money base={BigInt(bucket.amount)} hidden={profile.hidden} />
              </span>
              <span className="option-check" aria-hidden="true">
                <Check size={16} strokeWidth={3} />
              </span>
            </button>
          ))}
        </section>
      ) : null}
      <label className="field">
        PIN
        <input type="password" value={pin} onChange={(event) => setPin(event.target.value)} />
      </label>
      <Problem>{error}</Problem>
      {done ? <Note caution>{done}</Note> : null}
      {confirmed ? (
        <button type="button" className="btn full" disabled={!online || !chosen || pin.length < 6} onClick={() => void send()}>
          Send to M-Pesa (simulated)
        </button>
      ) : (
        <button
          type="button"
          className="btn full"
          disabled={!online || !chosen}
          onClick={() => {
            if (pin.length < 6) {
              setError("Enter the PIN that opens this wallet.");
              return;
            }
            setError("");
            setConfirmed(true);
          }}
        >
          Confirm
        </button>
      )}
    </Frame>
  );
}
