import { groundSentence } from "./llm.js";
import { SPEECH_LIMIT } from "./speech.js";

export const EXPLAIN_FALLBACK = "I can only explain the figures already on this screen.";
export const EXPLAIN_REFUSAL = "I can explain your money. I never ask for or repeat a PIN or recovery words.";

const SECRET = /\b(recovery words?|seed phrase|mnemonic|private key|passphrase|pin)\b/i;

/** A run of words with no figures is how a recovery phrase is written. */
export function looksLikeWordList(text: string): boolean {
  const words = text.trim().split(/\s+/);
  return words.length >= 12 && words.every((word) => /^[a-z]+$/i.test(word));
}

export function refusesSecret(text: string): boolean {
  return SECRET.test(text);
}

function firstSentences(text: string, count: number): string {
  const parts = text
    .trim()
    .split(/(?<=[.!?])\s+/)
    .filter((part) => part.trim() !== "");
  return parts.slice(0, count).join(" ").trim();
}

/**
 * The spoken answer may use numbers from the facts and nothing else.
 * A secret in the question, the facts, or the answer is replaced with a refusal.
 * A reply that is too long to speak safely becomes the fixed fallback, so a
 * number is never cut in half.
 */
export function explainReply(question: string, facts: string, sentence: string): string {
  if (
    refusesSecret(question) ||
    refusesSecret(facts) ||
    refusesSecret(sentence) ||
    looksLikeWordList(facts) ||
    looksLikeWordList(question)
  ) {
    return EXPLAIN_REFUSAL;
  }
  const brief = firstSentences(groundSentence(sentence, facts), 2);
  if (refusesSecret(brief)) return EXPLAIN_REFUSAL;
  if (brief.length === 0 || brief.length > SPEECH_LIMIT) return EXPLAIN_FALLBACK;
  return brief;
}
