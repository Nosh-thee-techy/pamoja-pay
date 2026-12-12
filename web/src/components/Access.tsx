import { useEffect, useState } from "react";

type Help = "read" | "listen" | "sign";

// Missing clips are hidden. We do not invent a signer.
export function SignClip({ step }: { step: string }) {
  const [gone, setGone] = useState(false);
  if (gone) return null;
  return (
    <video
      className="video"
      controls
      playsInline
      src={`/ksl/${step}.mp4`}
      onError={() => setGone(true)}
    >
      <track kind="captions" />
    </video>
  );
}

function swahiliAvailable(): boolean {
  return window.speechSynthesis?.getVoices().some((voice) => voice.lang.toLowerCase().startsWith("sw")) ?? false;
}

export function Speak({ text, read }: { text?: string; read?: () => string }) {
  const [swahili, setSwahili] = useState(false);
  useEffect(() => {
    const sync = () => setSwahili(swahiliAvailable());
    sync();
    window.speechSynthesis?.addEventListener("voiceschanged", sync);
    return () => window.speechSynthesis?.removeEventListener("voiceschanged", sync);
  }, []);
  return (
    <button
      type="button"
      className="btn secondary"
      onClick={() => {
        const utterance = new SpeechSynthesisUtterance(read?.() || text || "");
        utterance.lang = swahili ? "sw" : "en";
        window.speechSynthesis.cancel();
        window.speechSynthesis.speak(utterance);
      }}
    >
      Listen{swahili ? " in Swahili" : ""}
    </button>
  );
}

// Voice can fill a field. It cannot approve a payment. The person confirms the
// heard text before it replaces what they typed.
export function VoiceFill({ onConfirm }: { onConfirm: (value: string) => void }) {
  const [heard, setHeard] = useState("");
  const Ctor = window.SpeechRecognition ?? window.webkitSpeechRecognition;
  if (!Ctor) return <p className="muted">This browser has no speech input. You can type instead.</p>;
  return (
    <div className="stack-s">
      <button
        type="button"
        className="btn secondary"
        onClick={() => {
          const recognition = new Ctor();
          recognition.lang = "en";
          recognition.onresult = (event) => {
            setHeard(event.results[0]?.[0]?.transcript ?? "");
          };
          recognition.start();
        }}
      >
        Speak
      </button>
      {heard ? (
        <>
          <p>We heard: {heard}</p>
          <button type="button" className="btn" onClick={() => onConfirm(heard)}>
            Use this text
          </button>
        </>
      ) : null}
    </div>
  );
}

export function AccessExtras({
  help,
  step,
  text,
  onVoice,
}: {
  help: Help;
  step: string;
  text: string;
  onVoice?: (value: string) => void;
}) {
  if (help === "sign") return <SignClip step={step} />;
  if (help === "listen") {
    return (
      <div className="stack-s">
        <Speak text={text} />
        {onVoice ? <VoiceFill onConfirm={onVoice} /> : null}
      </div>
    );
  }
  return null;
}
