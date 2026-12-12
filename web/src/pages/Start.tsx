import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { api } from "../api/client";
import { AccessExtras } from "../components/Access";
import { plainError } from "../lib/flow";
import { useProfile, type Help, type Intent } from "../state/profile";
import { createVault, signWithWords } from "../wallet/vault";

const HELP: Array<{ id: Help; label: string }> = [
  { id: "read", label: "Read and type" },
  { id: "listen", label: "Listen and speak" },
  { id: "sign", label: "Sign language" },
];

const INTENTS: Array<{ id: Intent; label: string; role: "earner" | "business" }> = [
  { id: "earn", label: "I get paid", role: "earner" },
  { id: "pay", label: "I pay people", role: "business" },
  { id: "both", label: "Both", role: "business" },
];

// A wallet is created here and encrypted before anything is stored. The PIN
// and the recovery words are not fields the server accepts.
export function Start() {
  const { profile, setProfile } = useProfile();
  const [step, setStep] = useState(0);
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const intent = INTENTS.find((item) => item.id === profile.intent) ?? INTENTS[0]!;

  useEffect(() => {
    const asked = new URLSearchParams(window.location.search).get("intent");
    if (asked === "earn" || asked === "pay" || asked === "both") setProfile({ intent: asked });
    // The query is read once. setProfile changes every render, so it is not a dependency.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function finish() {
    setBusy(true);
    setError("");
    try {
      const created = await createVault(pin);
      const nonce = await api.nonce(created.address);
      const signed = await signWithWords(created.words, nonce.message);
      const user = await api.verify({
        address: signed.address,
        signature: signed.signature,
        key: signed.key,
        display_name: profile.name,
        role: intent.role,
      });
      queryClient.setQueryData(["me"], user);
      navigate("/onboard");
    } catch (cause) {
      setError(plainError(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="app stack">
      <p className="muted">Step {step + 1} of 4</p>
      <div className="progress" aria-hidden="true">
        <span style={{ width: `${((step + 1) / 4) * 100}%` }} />
      </div>
      {step === 0 ? (
        <>
          <h1>How would you like help?</h1>
          <AccessExtras help={profile.help} step="help" text="How would you like help?" />
          <div className="stack">
            {HELP.map((item) => (
              <button
                key={item.id}
                type="button"
                className="btn secondary"
                aria-pressed={profile.help === item.id}
                onClick={() => setProfile({ help: item.id })}
              >
                {item.label}
              </button>
            ))}
          </div>
          <button type="button" className="btn" onClick={() => setStep(1)}>
            Continue
          </button>
        </>
      ) : null}
      {step === 1 ? (
        <>
          <h1>What do you want to do?</h1>
          <AccessExtras help={profile.help} step="role" text="I get paid, I pay people, or both." />
          <div className="stack">
            {INTENTS.map((item) => (
              <button
                key={item.id}
                type="button"
                className="btn secondary"
                aria-pressed={profile.intent === item.id}
                onClick={() => setProfile({ intent: item.id })}
              >
                {item.label}
              </button>
            ))}
          </div>
          <button type="button" className="btn" onClick={() => setStep(2)}>
            Continue
          </button>
        </>
      ) : null}
      {step === 2 ? (
        <>
          <h1>What should we call you?</h1>
          <AccessExtras
            help={profile.help}
            step="name"
            text="Your name, and a phone number if you want one."
            onVoice={(value) => setProfile({ name: value })}
          />
          <label className="field">
            Name
            <input value={profile.name} onChange={(event) => setProfile({ name: event.target.value })} />
          </label>
          <label className="field">
            Phone, if you want
            <input
              inputMode="tel"
              value={profile.phone}
              onChange={(event) => setProfile({ phone: event.target.value })}
            />
          </label>
          <p className="muted">Your phone stays on this device. We do not ask the server to store it.</p>
          <button type="button" className="btn" disabled={profile.name.trim().length < 1} onClick={() => setStep(3)}>
            Continue
          </button>
        </>
      ) : null}
      {step === 3 ? (
        <>
          <h1>We'll create your wallet. Only you can open it.</h1>
          <AccessExtras help={profile.help} step="wallet" text="Choose a PIN of at least 6 characters." />
          <p>Demo wallet for test money. Do not put real money in it.</p>
          <label className="field">
            PIN or passphrase
            <input
              type="password"
              autoComplete="new-password"
              minLength={6}
              value={pin}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? "pin-error" : undefined}
              onChange={(event) => setPin(event.target.value)}
            />
          </label>
          {error ? (
            <p id="pin-error" className="error">
              {error}
            </p>
          ) : null}
          <button type="button" className="btn" disabled={pin.length < 6 || busy} onClick={() => void finish()}>
            {busy ? "Creating your wallet" : "Create my wallet"}
          </button>
        </>
      ) : null}
      {step > 0 ? (
        <button type="button" className="btn secondary" onClick={() => setStep((value) => value - 1)}>
          Back
        </button>
      ) : null}
    </main>
  );
}
