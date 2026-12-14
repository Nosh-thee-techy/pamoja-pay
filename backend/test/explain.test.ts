import { afterAll, beforeAll, expect, test } from "vitest";
import { buildApp } from "../src/app.js";
import { migrate } from "../src/db/migrate.js";
import { EXPLAIN_FALLBACK, EXPLAIN_REFUSAL, explainReply } from "../src/services/explain.js";
import type { Llm } from "../src/services/runtime.js";
import { msingiSpeech } from "../src/services/speech.js";
import { createTestDb } from "./db.js";

const FACTS = "Available now 4200 tUSD. Locked 18000 tUSD.";

test("a reply may use only numbers that are already in the facts", () => {
  expect(explainReply("What is locked?", FACTS, "Locked is 18000 tUSD.")).toBe("Locked is 18000 tUSD.");
  expect(explainReply("What is locked?", FACTS, "Locked is 99999 tUSD.")).toBe(FACTS);
});

test("more than two sentences is cut down to two", () => {
  const sentence = "Available now 4200 tUSD. Locked 18000 tUSD. Needs opens today.";
  expect(explainReply("Tell me everything", FACTS, sentence)).toBe("Available now 4200 tUSD. Locked 18000 tUSD.");
});

test("a secret in the question, the facts, or the answer is refused", () => {
  expect(explainReply("What is my PIN?", FACTS, FACTS)).toBe(EXPLAIN_REFUSAL);
  expect(explainReply("Explain", "recovery words one two", FACTS)).toBe(EXPLAIN_REFUSAL);
  expect(explainReply("Explain", FACTS, "Your PIN is 1234.")).toBe(EXPLAIN_REFUSAL);
});

test("a list of words with no figures is refused", () => {
  const words = "alpha bravo charlie delta echo foxtrot golf hotel india juliet kilo lima";
  expect(explainReply("Read these", words, words)).toBe(EXPLAIN_REFUSAL);
});

test("one sentence too long to speak becomes the fixed fallback", () => {
  const sentence = `Available now 4200 tUSD ${"exactly ".repeat(80)}`;
  expect(sentence.length).toBeGreaterThan(400);
  expect(explainReply("Explain", FACTS, sentence)).toBe(EXPLAIN_FALLBACK);
});

test("the voice request sends the sentence and keeps the key out of errors", async () => {
  let seen: { url: string; auth: string; body: unknown } | null = null;
  const key = "msk_test_key_value";
  const speak = msingiSpeech({
    apiKey: key,
    fetch: async (url, init) => {
      seen = {
        url,
        auth: String((init.headers as Record<string, string>).Authorization),
        body: JSON.parse(String(init.body)),
      };
      return new Response(JSON.stringify({ error: key }), { status: 402, headers: { "content-type": "application/json" } });
    },
  });
  await expect(speak("Locked is 18000 tUSD.")).rejects.toThrow("Voice failed (402)");
  await expect(speak("Locked is 18000 tUSD.")).rejects.toThrow(/^Voice failed \(402\)$/);
  expect(seen).toEqual({
    url: "https://api.msingiai.com/v1/audio/speech",
    auth: `Bearer ${key}`,
    body: { text: "Locked is 18000 tUSD.", voice_id: "male" },
  });
});

test("a wav comes back and a network failure stays generic", async () => {
  const wav = new Uint8Array(64);
  wav.set([0x52, 0x49, 0x46, 0x46], 0);
  const speak = msingiSpeech({
    apiKey: "msk_test_key_value",
    baseUrl: "https://voice.example/",
    voiceId: "female",
    fetch: async () => new Response(wav, { status: 200, headers: { "content-type": "audio/wav" } }),
  });
  const bytes = await speak("Habari.");
  expect(bytes[0]).toBe(0x52);
  const down = msingiSpeech({
    apiKey: "msk_test_key_value",
    fetch: async () => {
      throw new Error("socket hang up with msk_test_key_value");
    },
  });
  await expect(down("Habari.")).rejects.toThrow("Voice is unavailable");
});

const db = await createTestDb();
const spoken: string[] = [];
const asked: string[] = [];
const llm: Llm = {
  async draftPay() {
    return { type: "question", question: "unused" };
  },
  async describeChanges(facts) {
    return facts;
  },
  async explain(question) {
    asked.push(question);
    return "Locked is 99999 tUSD.";
  },
};
const app = buildApp({
  db,
  logger: false,
  runtime: {
    llm,
    speak: async (text) => {
      spoken.push(text);
      const wav = new Uint8Array(32);
      wav[0] = 0x52;
      return wav;
    },
  },
});

beforeAll(async () => {
  await migrate(db);
  await app.ready();
});

afterAll(async () => {
  await app.close();
  await db.close();
});

test("POST /agent/explain speaks the grounded reply and not an invented number", async () => {
  spoken.length = 0;
  const response = await app.inject({
    method: "POST",
    url: "/agent/explain",
    payload: { question: "What is locked?", facts: FACTS },
  });
  expect(response.statusCode).toBe(200);
  const body = response.json() as { reply: string; audio: string; voice: string };
  expect(body.reply).toBe(FACTS);
  expect(body.voice).toBe("msingi");
  expect(body.audio.length).toBeGreaterThan(10);
  expect(spoken).toEqual([FACTS]);
  expect(response.body).not.toContain("99999");
});

test("POST /agent/explain refuses a PIN question before speaking it", async () => {
  spoken.length = 0;
  asked.length = 0;
  const response = await app.inject({
    method: "POST",
    url: "/agent/explain",
    payload: { question: "Read my PIN 1234", facts: FACTS },
  });
  expect(response.statusCode).toBe(200);
  expect(response.json()).toMatchObject({ reply: EXPLAIN_REFUSAL, voice: "msingi" });
  expect(spoken).toEqual([EXPLAIN_REFUSAL]);
  expect(asked).toEqual([]);
  expect(response.body).not.toContain("1234");
});
