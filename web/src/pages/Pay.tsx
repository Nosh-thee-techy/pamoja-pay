import { useState } from "react";
import { useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { api } from "../api/client";
import { Band, BucketIcon, bucketWord } from "../components/Band";
import { AmountField } from "../components/AmountField";
import { Money } from "../components/Money";
import { phaseFromStatus, phaseLabel, plainError, type PayPhase } from "../lib/flow";
import { useOnline } from "../state/profile";

// The payer does not need an account. Done appears only after the payment
// call succeeds with a confirmed record. Simulated M-Pesa is named as such.
export function Pay() {
  const { slug = "" } = useParams();
  const link = useQuery({ queryKey: ["link", slug], queryFn: () => api.publicLink(slug) });
  const [amount, setAmount] = useState<bigint | null>(null);
  const [name, setName] = useState("");
  const [step, setStep] = useState<"amount" | "review" | "status">("amount");
  const [phase, setPhase] = useState<PayPhase>("sent");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const online = useOnline();
  const fixed = link.data?.amount ? BigInt(link.data.amount) : null;
  const paying = fixed ?? amount;
  const quote = useQuery({
    queryKey: ["quote", slug, paying?.toString()],
    queryFn: () => api.quote(slug, (paying ?? 0n).toString()),
    enabled: step !== "amount" && paying !== null && paying > 0n,
  });

  async function paySim() {
    if (!paying) return;
    setStep("status");
    setPhase(phaseFromStatus(null));
    setPhase("confirming");
    try {
      const receipt = await api.simPay({ slug, amount: paying.toString(), payer_name: name || "Payer" });
      setNotice(receipt.notice);
      setPhase(phaseFromStatus("confirmed"));
    } catch (cause) {
      setError(plainError(cause));
      setPhase("failed");
    }
  }

  if (link.isLoading) return <main className="app"><p>Loading this pay link…</p></main>;
  if (link.isError) return <main className="app"><p className="error">{plainError(link.error)}</p></main>;
  const payee = link.data?.payee_name ?? "them";

  return (
    <main className="app stack">
      {step === "amount" ? (
        <>
          <h1>You're paying {payee}</h1>
          {fixed ? <Money base={fixed} large words /> : <AmountField id="pay-amount" label="Amount in tUSD" value={amount} onChange={setAmount} />}
          <label className="field">
            Your name
            <input value={name} onChange={(event) => setName(event.target.value)} />
          </label>
          <button type="button" className="btn" disabled={!paying || paying <= 0n} onClick={() => setStep("review")}>
            Review payment
          </button>
        </>
      ) : null}
      {step === "review" && quote.isLoading ? <p>Loading the full cost…</p> : null}
      {step === "review" && quote.isError ? <p className="error">{plainError(quote.error)}</p> : null}
      {step === "review" && quote.data ? (
        <>
          <h1>Check this payment</h1>
          <Band needs={link.data?.needs_bps ?? 0} wants={link.data?.wants_bps ?? 0} savings={link.data?.savings_bps ?? 0} />
          {(["needs", "wants", "savings"] as const).map((kind) => (
            <div className="bucket" key={kind}>
              <BucketIcon kind={kind} />
              <span>{bucketWord(kind)}</span>
              <Money base={BigInt(quote.data[kind])} words />
            </div>
          ))}
          <p>Fee</p>
          <Money base={BigInt(quote.data.fee)} words />
          <p>You pay</p>
          <Money base={BigInt(quote.data.payer_total)} large words />
          <p>{payee} gets 100% of the amount. The fee is paid by you.</p>
          {error ? <p className="error">{error}</p> : null}
          <button type="button" className="btn" disabled={!online} onClick={() => void paySim()}>
            Pay with M-Pesa (simulated)
          </button>
          <button
            type="button"
            className="btn secondary"
            onClick={() => {
              setError("Wallet payment needs the payment scripts. They are not deployed yet, so nothing was sent. Use the simulated button if you are trying the demo.");
            }}
          >
            Pay with a Cardano wallet
          </button>
        </>
      ) : null}
      {step === "status" ? (
        <>
          <h1>{phaseLabel(phase)}</h1>
          <div className="status" aria-live="polite">
            {(["sent", "confirming", "done"] as const).map((item) => (
              <span key={item} data-on={phase === item}>
                {phaseLabel(item)}
              </span>
            ))}
          </div>
          <p>You can close this page. We will not say Done until the payment is confirmed.</p>
          {notice ? <p className="banner">{notice}</p> : null}
          {error ? <p className="error">{error}</p> : null}
          {phase === "done" ? (
            <button type="button" className="btn secondary" onClick={() => void navigator.share?.({ text: `Paid ${payee} on Mshahara` })}>
              Share receipt
            </button>
          ) : null}
        </>
      ) : null}
    </main>
  );
}
