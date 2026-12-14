import { useState } from "react";
import { useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Check, FlaskConical, Share2 } from "lucide-react";
import { api } from "../api/client";
import { Band, BucketTile, bucketWord } from "../components/Band";
import { AmountField } from "../components/AmountField";
import { Money } from "../components/Money";
import { RateNote } from "../components/Shell";
import { Avatar, Mark, Note, Problem } from "../components/ui";
import { phaseFromStatus, phaseLabel, plainError, type PayPhase } from "../lib/flow";
import { useOnline } from "../state/profile";

const PHASES = ["sent", "confirming", "done"] as const;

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

  if (link.isLoading) return <main className="screen"><p className="muted">Loading this pay link…</p></main>;
  if (link.isError) return <main className="screen"><Problem>{plainError(link.error)}</Problem></main>;
  const payee = link.data?.payee_name ?? "them";
  const at = PHASES.indexOf(phase as (typeof PHASES)[number]);

  return (
    <main className="screen">
      <header className="between">
        <span className="brand">
          <Mark /> Mshahara
        </span>
        <span className="pill">
          <FlaskConical aria-hidden="true" size={14} /> Test money
        </span>
      </header>
      {step === "amount" ? (
        <>
          <section className="item">
            <Avatar name={payee} large />
            <div>
              <h1>You're paying {payee}</h1>
              {link.data?.label ? <p className="muted">{link.data.label}</p> : null}
            </div>
            <span />
          </section>
          <section className="card">
            {fixed ? (
              <Money base={fixed} large words />
            ) : (
              <AmountField id="pay-amount" label="Amount in tUSD" value={amount} onChange={setAmount} />
            )}
          </section>
          <label className="field">
            Your name
            <input autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} />
          </label>
          <button type="button" className="btn full" disabled={!paying || paying <= 0n} onClick={() => setStep("review")}>
            Review payment
          </button>
        </>
      ) : null}
      {step === "review" && quote.isLoading ? <p className="muted">Loading the full cost…</p> : null}
      {step === "review" && quote.isError ? <Problem>{plainError(quote.error)}</Problem> : null}
      {step === "review" && quote.data ? (
        <>
          <div className="row">
            <button type="button" className="icon-btn" aria-label="Change the amount" onClick={() => setStep("amount")}>
              <ArrowLeft aria-hidden="true" size={20} />
            </button>
            <h1>Check this payment</h1>
          </div>
          <section className="card">
            <h2>Where {payee}'s money goes</h2>
            <Band needs={link.data?.needs_bps ?? 0} wants={link.data?.wants_bps ?? 0} savings={link.data?.savings_bps ?? 0} />
            <ul className="rows">
              {(["needs", "wants", "savings"] as const).map((kind) => (
                <li className="item" key={kind}>
                  <BucketTile kind={kind} />
                  <p className="item-title">{bucketWord(kind)}</p>
                  <Money base={BigInt(quote.data[kind])} words align="end" />
                </li>
              ))}
            </ul>
          </section>
          <section className="card">
            <dl className="sum">
              <div>
                <dt>{payee} gets</dt>
                <dd>
                  <Money base={BigInt(quote.data.amount)} align="end" />
                </dd>
              </div>
              <div>
                <dt>Fee</dt>
                <dd>
                  <Money base={BigInt(quote.data.fee)} words align="end" />
                </dd>
              </div>
              <div className="total">
                <dt>You pay</dt>
                <dd>
                  <Money base={BigInt(quote.data.payer_total)} large words align="end" />
                </dd>
              </div>
            </dl>
            <p className="muted small">{payee} gets 100% of the amount. The fee is paid by you.</p>
          </section>
          <Problem>{error}</Problem>
          <div className="actions">
            <button type="button" className="btn full" disabled={!online} onClick={() => void paySim()}>
              Pay with M-Pesa (simulated)
            </button>
            <button
              type="button"
              className="btn secondary full"
              onClick={() => {
                setError("Wallet payment needs the payment scripts. They are not deployed yet, so nothing was sent. Use the simulated button if you are trying the demo.");
              }}
            >
              Pay with a Cardano wallet
            </button>
          </div>
        </>
      ) : null}
      {step === "status" ? (
        <>
          <section className="card">
            <h1>{phaseLabel(phase)}</h1>
            <ol className="steps-line" aria-live="polite">
              {PHASES.map((item, index) => (
                <li key={item} data-state={at < 0 ? "next" : index < at ? "past" : index === at ? "now" : "next"}>
                  {index < at || (index === at && item === "done") ? <Check aria-hidden="true" size={18} /> : <span aria-hidden="true">{index + 1}</span>}
                  {phaseLabel(item)}
                </li>
              ))}
            </ol>
            <p className="muted">You can close this page. We will not say Done until the payment is confirmed.</p>
          </section>
          {notice ? <Note caution>{notice}</Note> : null}
          <Problem>{error}</Problem>
          {phase === "done" ? (
            <button type="button" className="btn secondary full" onClick={() => void navigator.share?.({ text: `Paid ${payee} on Mshahara` })}>
              <Share2 aria-hidden="true" size={18} /> Share receipt
            </button>
          ) : null}
        </>
      ) : null}
      <RateNote />
    </main>
  );
}
