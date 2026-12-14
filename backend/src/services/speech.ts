/** One reply, kept short so a phone is not waiting on a long recording. */
export const SPEECH_LIMIT = 400;

export type SpeechFetch = (url: string, init: RequestInit) => Promise<Response>;

/**
 * Msingi reads a sentence and returns a wav. The key is sent only on this
 * request. Failures name the status, never the key or the response body.
 */
export function msingiSpeech(options: {
  apiKey: string;
  baseUrl?: string;
  voiceId?: string;
  fetch?: SpeechFetch;
  timeoutMs?: number;
}): (text: string) => Promise<Uint8Array> {
  const base = (options.baseUrl ?? "https://api.msingiai.com").replace(/\/$/, "");
  const voiceId = options.voiceId ?? "male";
  const call = options.fetch ?? fetch;
  const timeoutMs = options.timeoutMs ?? 20_000;
  return async (text) => {
    const spoken = text.trim();
    if (spoken.length < 1 || spoken.length > SPEECH_LIMIT) {
      throw new Error("Voice text is the wrong length");
    }
    let response: Response;
    try {
      response = await call(`${base}/v1/audio/speech`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${options.apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ text: spoken, voice_id: voiceId }),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch {
      throw new Error("Voice is unavailable");
    }
    if (!response.ok) throw new Error(`Voice failed (${response.status})`);
    const bytes = new Uint8Array(await response.arrayBuffer());
    const type = response.headers.get("content-type") ?? "";
    // A JSON error page is not a recording, even when the status was 200.
    if (type.includes("json") || bytes.length < 16 || bytes[0] === 0x7b) {
      throw new Error("Voice returned no audio");
    }
    return bytes;
  };
}
