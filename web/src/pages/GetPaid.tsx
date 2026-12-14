import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Copy, Download, KeyRound, Link2, MessageCircle } from "lucide-react";
import { api } from "../api/client";
import { Frame } from "../components/Shell";
import { PageHead, Problem, Tile } from "../components/ui";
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
      <PageHead title="Get paid">Share one link. The payer needs no account.</PageHead>
      {ready === null ? <p className="muted">Checking this wallet…</p> : null}
      {ready === false && !words ? (
        <section className="card">
          <Tile tone="warn">
            <KeyRound size={20} />
          </Tile>
          <h2>First, save your recovery words</h2>
          <p className="muted">
            Before anyone can pay you, write down the recovery words. Anyone with them can open this wallet. Mshahara
            never sees them.
          </p>
          <label className="field">
            PIN
            <input type="password" value={pin} onChange={(event) => setPin(event.target.value)} />
          </label>
          <Problem>{error}</Problem>
          <button type="button" className="btn full" onClick={() => void reveal()}>
            Show my recovery words
          </button>
        </section>
      ) : null}
      {words ? (
        <>
          <section className="card">
            <h2>Your recovery words</h2>
            <p className="muted small">Write them on paper, in this order. Do not screenshot them.</p>
            <ol className="words-grid">
              {words.map((word, index) => (
                <li key={`${index}-${word}`}>{word}</li>
              ))}
            </ol>
          </section>
          <section className="card">
            <h2>Check three of them</h2>
            {quiz.map((index, position) => (
              <label key={index} className="field">
                Word {index + 1}
                <input
                  autoComplete="off"
                  autoCapitalize="none"
                  value={answers[position] ?? ""}
                  onChange={(event) => {
                    const next = [...answers];
                    next[position] = event.target.value;
                    setAnswers(next);
                  }}
                />
              </label>
            ))}
            <Problem>{error}</Problem>
            <button type="button" className="btn full" onClick={() => void confirmWords()}>
              I wrote them down
            </button>
          </section>
        </>
      ) : null}
      {ready ? (
        <>
          <section className="card">
            <h2>New pay link</h2>
            <label className="field">
              Label, if you want one
              <input value={label} onChange={(event) => setLabel(event.target.value)} />
            </label>
            <label className="field">
              Fixed amount in tUSD, or leave blank
              <input inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} />
            </label>
            <Problem>{error}</Problem>
            <button type="button" className="btn full" disabled={!online} onClick={() => void makeLink()}>
              <Link2 aria-hidden="true" size={18} /> Create link
            </button>
          </section>
          {slug ? (
            <section className="card">
              <h2>Your link is ready</h2>
              <div className="qr">
                <canvas ref={canvas} aria-label="Pay link QR code" />
                <p className="linkbox">{url}</p>
              </div>
              <div className="actions">
                <button type="button" className="btn full" onClick={() => void navigator.clipboard.writeText(url)}>
                  <Copy aria-hidden="true" size={18} /> Copy link
                </button>
                <a className="btn secondary full" href={`https://wa.me/?text=${encodeURIComponent(url)}`}>
                  <MessageCircle aria-hidden="true" size={18} /> Share on WhatsApp
                </a>
                <button
                  type="button"
                  className="btn secondary full"
                  onClick={() => {
                    const data = canvas.current?.toDataURL("image/png");
                    if (!data) return;
                    const link = document.createElement("a");
                    link.href = data;
                    link.download = "mshahara-pay-link.png";
                    link.click();
                  }}
                >
                  <Download aria-hidden="true" size={18} /> Download QR
                </button>
              </div>
              <details className="more">
                <summary>Details</summary>
                <p>Account id {me.data?.id}</p>
                <p>A business needs this id to save you on their team. A pay link does not reveal it.</p>
              </details>
            </section>
          ) : null}
        </>
      ) : null}
    </Frame>
  );
}
