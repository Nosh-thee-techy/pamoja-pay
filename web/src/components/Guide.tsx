import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Volume2, X } from "lucide-react";
import { explainMoney, playWav } from "../api/explain";
import type { Dashboard, Goal, HistoryBody, Plan } from "../api/types";
import { plainError } from "../lib/flow";
import { screenFacts } from "../lib/guide";
import { useProfile } from "../state/profile";
import { VoiceFill } from "./Access";
import { Mark, Problem } from "./ui";

// One place to ask about the figures on the current screen. The reply is
// spoken by the server. This control cannot approve or send a payment.
export function Guide() {
  const client = useQueryClient();
  const { profile } = useProfile();
  const [open, setOpen] = useState(false);
  const [question, setQuestion] = useState("");
  const [reply, setReply] = useState("");
  const [audio, setAudio] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [needTap, setNeedTap] = useState(false);

  async function ask(text: string) {
    const next = text.trim();
    if (next === "" || busy) return;
    setQuestion(next);
    setBusy(true);
    setError("");
    setReply("");
    setAudio(null);
    setNeedTap(false);
    try {
      const facts = screenFacts({
        hidden: profile.hidden,
        dashboard: client.getQueryData<Dashboard>(["dashboard"]),
        plan: client.getQueryData<Plan>(["plan"]),
        goals: client.getQueryData<Goal[]>(["goals"]),
        history: client.getQueryData<HistoryBody>(["history"]),
      });
      const result = await explainMoney(next, facts);
      setReply(result.reply);
      setAudio(result.audio);
      if (result.audio) setNeedTap(!(await playWav(result.audio)));
    } catch (cause) {
      setError(plainError(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="guide">
      {open ? (
        <section className="guide-panel" aria-label="Ask about your money">
          <div className="between">
            <h2>Ask about your money</h2>
            <button type="button" className="icon-btn" aria-label="Close" onClick={() => setOpen(false)}>
              <X aria-hidden="true" size={18} />
            </button>
          </div>
          <p className="muted small">I explain the figures on this screen. I can't move money.</p>
          <label className="field">
            Your question
            <input
              value={question}
              maxLength={300}
              onChange={(event) => setQuestion(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") void ask(question);
              }}
            />
          </label>
          {profile.help === "listen" ? <VoiceFill onConfirm={(value) => void ask(value)} /> : null}
          <button type="button" className="btn full" disabled={busy || question.trim() === ""} onClick={() => void ask(question)}>
            {busy ? "Thinking" : "Ask"}
          </button>
          {reply ? <p>{reply}</p> : null}
          {needTap && audio ? (
            <button type="button" className="btn secondary full" onClick={() => void playWav(audio).then((ok) => setNeedTap(!ok))}>
              <Volume2 aria-hidden="true" size={18} /> Hear it
            </button>
          ) : null}
          {reply && !audio && !busy ? <p className="meta">The voice is not available, so this answer is text.</p> : null}
          <Problem>{error}</Problem>
        </section>
      ) : null}
      <button
        type="button"
        className="guide-launch"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <Mark size={22} /> Ask
      </button>
    </div>
  );
}
