import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../api/client";
import { BucketIcon, bucketWord } from "../components/Band";
import { Money } from "../components/Money";
import { Frame } from "../components/Shell";
import { plainError } from "../lib/flow";
import { useOnline, useProfile } from "../state/profile";

// Claim lists what is already open. The simulated M-Pesa send is labeled and
// does not pretend a chain withdrawal happened.
export function Claim() {
  const { profile } = useProfile();
  const online = useOnline();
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
      setDone("Send to M-Pesa is simulated. Simulated shillings. Not an M-Pesa payment and not real money.");
    } catch (cause) {
      setError(plainError(cause));
    }
  }

  return (
    <Frame>
      <h1>Claim</h1>
      <p>A small network fee in test ADA is paid on top. It is not taken from this amount.</p>
      {dash.isLoading ? <p>Loading what you can take…</p> : null}
      {open.length === 0 ? <p>Nothing is open yet.</p> : null}
      {open.map((bucket) => (
        <button
          key={bucket.id}
          type="button"
          className="bucket"
          aria-pressed={chosen === bucket.id}
          onClick={() => setChosen(bucket.id)}
        >
          <BucketIcon kind={bucket.kind} />
          <span>{bucketWord(bucket.kind)}</span>
          <Money base={BigInt(bucket.amount)} hidden={profile.hidden} />
        </button>
      ))}
      <label className="field">
        PIN
        <input type="password" value={pin} onChange={(event) => setPin(event.target.value)} />
      </label>
      {error ? <p className="error">{error}</p> : null}
      {done ? <p className="banner">{done}</p> : null}
      {confirmed ? (
        <button type="button" className="btn" disabled={!online || !chosen || pin.length < 6} onClick={() => void send()}>
          Send to M-Pesa (simulated)
        </button>
      ) : (
        <button
          type="button"
          className="btn"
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
