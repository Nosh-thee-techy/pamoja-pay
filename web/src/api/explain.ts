export type Explanation = {
  reply: string;
  audio: string | null;
  voice: "msingi" | "none";
};

// Always the real API. The figures it explains are the ones already on the screen.
// The voice key stays on the server. This sends the question and the figures
// already on the screen, and gets back a reply plus a wav.
export async function explainMoney(question: string, facts: string): Promise<Explanation> {
  const response = await fetch("/api/agent/explain", {
    method: "POST",
    credentials: "include",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ question, facts }),
  });
  const data = (await response.json()) as Explanation & { error?: { message?: string } };
  if (!response.ok) throw new Error(data.error?.message ?? "Something went wrong. Try again.");
  if (typeof data.reply !== "string" || data.reply.trim() === "") {
    throw new Error("No explanation came back.");
  }
  return { reply: data.reply, audio: data.audio ?? null, voice: data.voice === "msingi" ? "msingi" : "none" };
}

export async function playWav(base64: string): Promise<boolean> {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  const url = URL.createObjectURL(new Blob([bytes], { type: "audio/wav" }));
  try {
    await new Audio(url).play();
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    return true;
  } catch {
    URL.revokeObjectURL(url);
    return false;
  }
}
