import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../api/client";
import { Frame } from "../components/Shell";
import { plainError } from "../lib/flow";
import { parseTusd } from "../lib/money";
import { useOnline } from "../state/profile";
import { markRecovery, openVault, recoveryDone } from "../wallet/vault";

// The pay link is hidden until three recovery words are confirmed. The words
// are decrypted only for that check and are not sent anywhere.
export function GetPaid() {
  const [ready, setReady] = useState<boolean | null>(null);
  const [pin, setPin] = useState("");
  const [words, setWords] = useState<string[] | null>(null);
  const [quiz, setQuiz] = useState<number[]>([]);
  const [answers, setAnswers] = useState<string[]>(["", "", ""]);
  const [slug, setSlug] = useState<string | null>(null);
  const [label, setLabel] = useState("");
  const [amount, setAmount] = useState("");
  const [error, setError] = useState("");
  const canvas = useRef<HTMLCanvasElement>(null);
  const online = useOnline();
  const me = useQuery({ queryKey: ["me"], queryFn: () => api.me() });

  useEffect(() => {
    void recoveryDone().then(setReady);
  }, []);

  useEffect(() => {
    if (!slug || !canvas.current) return;
    const url = `${window.location.origin}/pay/${slug}`;
    void import("qrcode").then((QR) => {
      if (canvas.current) void QR.toCanvas(canvas.current, url, { width: 220, margin: 1 });
    });
  }, [slug]);

  async function reveal() {
    setError("");
    try {
      const opened = await openVault(pin);
      const picks = [2, 7, 11].filter((index) => index < opened.words.length);
      setWords(opened.words);
      setQuiz(picks);
    } catch (cause) {
      setError(plainError(cause));
    }
  }

  async function confirmWords() {
    if (!words) return;
    const ok = quiz.every((index, position) => answers[position]?.trim().toLowerCase() === words[index]?.toLowerCase());
    if (!ok) {
      setError("Those words do not match. Look again, then try the three questions.");
      return;
    }
    await markRecovery();
    setWords(null);
    setReady(true);
  }

  async function makeLink() {
    setError("");
    try {
      const parsed = amount.trim() === "" ? null : parseTusd(amount);
      if (amount.trim() !== "" && (!parsed || parsed <= 0n)) throw new Error("Enter an amount greater than zero, or leave it open.");
      const created = await api.createLink({ amount: parsed ? parsed.toString() : null, label: label || null });
      setSlug(created.slug);
    } catch (cause) {
      setError(plainError(cause));
    }
  }

  const url = slug ? `${window.location.origin}/pay/${slug}` : "";

  return (
    <Frame>
      <h1>Get paid</h1>
      {ready === null ? <p>Checking this wallet…</p> : null}
      {ready === false && !words ? (
        <>
          <p>Before anyone can pay you, write down the recovery words. Anyone with them can open this wallet. Mshahara never sees them.</p>
          <label className="field">
            PIN
            <input type="password" value={pin} onChange={(event) => setPin(event.target.value)} />
          </label>
          {error ? <p className="error">{error}</p> : null}
          <button type="button" className="btn" onClick={() => void reveal()}>Show my recovery words</button>
        </>
      ) : null}
      {words ? (
        <>
          <ol>{words.map((word, index) => <li key={`${index}-${word}`}>{word}</li>)}</ol>
          {quiz.map((index, position) => (
            <label key={index} className="field">
              Word {index + 1}
              <input
                value={answers[position] ?? ""}
                onChange={(event) => {
                  const next = [...answers];
                  next[position] = event.target.value;
                  setAnswers(next);
                }}
              />
            </label>
          ))}
          {error ? <p className="error">{error}</p> : null}
          <button type="button" className="btn" onClick={() => void confirmWords()}>I wrote them down</button>
        </>
      ) : null}
      {ready ? (
        <>
          <label className="field">
            Label, if you want one
            <input value={label} onChange={(event) => setLabel(event.target.value)} />
          </label>
          <label className="field">
            Fixed amount in tUSD, or leave blank
            <input inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} />
          </label>
          {error ? <p className="error">{error}</p> : null}
          <button type="button" className="btn" disabled={!online} onClick={() => void makeLink()}>Create link</button>
          {slug ? (
            <>
              <p>{url}</p>
              <canvas ref={canvas} aria-label="Pay link QR code" />
              <button type="button" className="btn secondary" onClick={() => void navigator.clipboard.writeText(url)}>Copy link</button>
              <a className="btn secondary" href={`https://wa.me/?text=${encodeURIComponent(url)}`}>Share on WhatsApp</a>
              <button
                type="button"
                className="btn secondary"
                onClick={() => {
                  const data = canvas.current?.toDataURL("image/png");
                  if (!data) return;
                  const link = document.createElement("a");
                  link.href = data;
                  link.download = "mshahara-pay-link.png";
                  link.click();
                }}
              >
                Download QR
              </button>
              <details>
                <summary>Details</summary>
                <p>Account id {me.data?.id}</p>
                <p>A business needs this id to save you on their team. A pay link does not reveal it.</p>
              </details>
            </>
          ) : null}
        </>
      ) : null}
    </Frame>
  );
}
