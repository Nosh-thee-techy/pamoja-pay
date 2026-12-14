import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeftRight, Hand, HandCoins, Send, ShieldCheck, Type, Volume2 } from "lucide-react";
import { api } from "../api/client";
import { AccessExtras } from "../components/Access";
import { Note, Option, Problem, Tile, Wizard } from "../components/ui";
import { plainError } from "../lib/flow";
import { useProfile, type Help, type Intent } from "../state/profile";
import { createVault, signWithWords } from "../wallet/vault";

const HELP: Array<{ id: Help; label: string; Icon: typeof Type }> = [
  { id: "read", label: "Read and type", Icon: Type },
  { id: "listen", label: "Listen and speak", Icon: Volume2 },
  { id: "sign", label: "Sign language", Icon: Hand },
];

const INTENTS: Array<{ id: Intent; label: string; role: "earner" | "business"; Icon: typeof Type }> = [
  { id: "earn", label: "I get paid", role: "earner", Icon: HandCoins },
  { id: "pay", label: "I pay people", role: "business", Icon: Send },
  { id: "both", label: "Both", role: "business", Icon: ArrowLeftRight },
];

const STEPS = 4;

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

  const footer =
    step === 3 ? (
      <button type="button" className="btn full" disabled={pin.length < 6 || busy} onClick={() => void finish()}>
        {busy ? "Creating your wallet" : "Create my wallet"}
      </button>
    ) : (
      <button
        type="button"
        className="btn full"
        disabled={step === 2 && profile.name.trim().length < 1}
        onClick={() => setStep(step + 1)}
      >
        Continue
      </button>
    );

  return (
    <Wizard step={step} total={STEPS} onBack={step > 0 ? () => setStep((value) => value - 1) : undefined} footer={footer}>
      {step === 0 ? (
        <>
          <h1>How would you like help?</h1>
          <AccessExtras help={profile.help} step="help" text="How would you like help?" />
          <div className="stack-s">
            {HELP.map(({ id, label, Icon }) => (
              <Option
                key={id}
                icon={<Tile><Icon size={20} /></Tile>}
                title={label}
                pressed={profile.help === id}
                onSelect={() => setProfile({ help: id })}
              />
            ))}
          </div>
        </>
      ) : null}
      {step === 1 ? (
        <>
          <h1>What do you want to do?</h1>
          <AccessExtras help={profile.help} step="role" text="I get paid, I pay people, or both." />
          <div className="stack-s">
            {INTENTS.map(({ id, label, Icon }) => (
              <Option
                key={id}
                icon={<Tile><Icon size={20} /></Tile>}
                title={label}
                pressed={profile.intent === id}
                onSelect={() => setProfile({ intent: id })}
              />
            ))}
          </div>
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
            <input autoComplete="name" value={profile.name} onChange={(event) => setProfile({ name: event.target.value })} />
          </label>
          <label className="field">
            Phone, if you want
            <input
              inputMode="tel"
              autoComplete="tel"
              value={profile.phone}
              onChange={(event) => setProfile({ phone: event.target.value })}
            />
            <span className="hint">Your phone stays on this device. We do not ask the server to store it.</span>
          </label>
        </>
      ) : null}
      {step === 3 ? (
        <>
          <Tile><ShieldCheck size={20} /></Tile>
          <h1>We'll create your wallet. Only you can open it.</h1>
          <AccessExtras help={profile.help} step="wallet" text="Choose a PIN of at least 6 characters." />
          <Note caution>Demo wallet for test money. Do not put real money in it.</Note>
          <label className="field">
            PIN or passphrase
            <input
              type="password"
              autoComplete="new-password"
              minLength={6}
              value={pin}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? "pin-error" : "pin-hint"}
              onChange={(event) => setPin(event.target.value)}
            />
            <span className="hint" id="pin-hint">At least 6 characters.</span>
          </label>
          <Problem id="pin-error">{error}</Problem>
        </>
      ) : null}
    </Wizard>
  );
}
