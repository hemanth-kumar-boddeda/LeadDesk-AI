import "server-only";
// Fastest first: the flagship flash model is often overloaded on the free tier, and a 12 s
// timeout on it would add that much to every turn of a live call.
const STT_MODELS = (
  process.env.GEMINI_STT_MODELS ??
  "gemini-3.5-flash-lite,gemini-3-flash-preview,gemini-flash-lite-latest,gemini-3.8-flash"
)
  .split(",")
  .map((m) => m.trim())
  .filter(Boolean);

/**
 * Speech-to-text via Gemini's audio understanding. Unlike the browser's recogniser it needs no
 * language up front: it transcribes English, Telugu and Hindi in their own scripts.
 */

const PROMPT =
  "Transcribe this phone-call audio exactly as spoken, in the script of the language spoken. Telugu must be written in Telugu script. Hindi must be written in Devanagari script, never in Roman letters; write English loanwords spoken inside Hindi or Telugu sentences in that same script (for example टीथ क्लीनिंग, అపాయింట్మెంట్). English stays in English. Numbers spoken as digits stay digits. Output only the transcript, nothing else. If there is no speech or it is unintelligible, output nothing.";

export class SttError extends Error {
  constructor(
    message: string,
    readonly status = 502,
  ) {
    super(message);
  }
}

export async function transcribe(
  wav: Buffer,
  apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY,
): Promise<string> {
  if (!apiKey) throw new SttError("No Gemini key for speech recognition.", 503);
  let last: unknown;
  for (const model of STT_MODELS) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
        {
          method: "POST",
          signal: AbortSignal.timeout(9_000),
          headers: { "content-type": "application/json", "x-goog-api-key": apiKey },
          body: JSON.stringify({
            contents: [
              {
                parts: [
                  { text: PROMPT },
                  { inlineData: { mimeType: "audio/wav", data: wav.toString("base64") } },
                ],
              },
            ],
            generationConfig: { temperature: 0, thinkingConfig: { thinkingLevel: "LOW" } },
          }),
        },
      );
      if (res.status === 429 || res.status >= 500 || res.status === 404) {
        last = new SttError(`${model} ${res.status}`, res.status);
        continue;
      }
      const json = (await res.json()) as {
        candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] } }[];
        error?: { message?: string };
      };
      if (!res.ok)
        throw new SttError(
          json.error?.message ?? `Transcription failed (${res.status})`,
          res.status,
        );
      return (json.candidates?.[0]?.content?.parts ?? [])
        .filter((p) => !p.thought)
        .map((p) => p.text ?? "")
        .join("")
        .trim();
    } catch (e) {
      last = e;
      if (e instanceof SttError && e.status < 500 && e.status !== 429 && e.status !== 404) throw e;
    }
  }
  throw last instanceof SttError ? last : new SttError("Speech recognition is busy.", 503);
}
