import "server-only";

/**
 * Neural speech for the phone demo via Gemini's TTS models (free tier). Returns WAV bytes.
 * Falls back through models on overload; the browser falls back to its own voices if this fails.
 */

export type TtsRole = "receptionist" | "caller";

const MODELS = (
  process.env.GEMINI_TTS_MODELS ??
  "gemini-3.8-flash-lite-tts,gemini-3.8-flash-tts,gemini-3.1-flash-tts-preview,gemini-2.5-flash-preview-tts"
)
  .split(",")
  .map((m) => m.trim())
  .filter(Boolean);

const VOICE: Record<TtsRole, string> = {
  receptionist: process.env.GEMINI_TTS_RECEPTIONIST_VOICE ?? "Sulafat",
  caller: process.env.GEMINI_TTS_CALLER_VOICE ?? "Puck",
};

// No style instruction is sent with the text: the TTS model reads short lines' instructions aloud.
// Character comes from the voice itself (Sulafat is warm, Puck is casual).

const g = globalThis as typeof globalThis & { __leaddeskTtsCache?: Map<string, Buffer> };
const cache = (g.__leaddeskTtsCache ??= new Map());
const CACHE_MAX = 300;

export class TtsError extends Error {
  constructor(
    message: string,
    readonly status = 502,
  ) {
    super(message);
  }
}

/** Wraps raw 16-bit mono PCM in a WAV header (older TTS models return audio/L16). */
function pcmToWav(pcm: Buffer, rate = 24000): Buffer {
  const h = Buffer.alloc(44);
  h.write("RIFF", 0);
  h.writeUInt32LE(36 + pcm.length, 4);
  h.write("WAVE", 8);
  h.write("fmt ", 12);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(1, 22);
  h.writeUInt32LE(rate, 24);
  h.writeUInt32LE(rate * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write("data", 36);
  h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

export function toWav(mime: string, data: Buffer): Buffer {
  if (/wav/i.test(mime)) return data;
  const rate = Number(/rate=(\d+)/i.exec(mime)?.[1] ?? 24000);
  return pcmToWav(data, rate);
}

export async function synthesize(
  text: string,
  role: TtsRole,
  apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY,
): Promise<Buffer> {
  if (!apiKey) throw new TtsError("No Gemini key for voice.", 503);
  const key = `v2|${role}|${text}`;
  const hit = cache.get(key);
  if (hit) return hit;

  let last: unknown;
  // Two passes over the models: the free tier is often busy for a second or two, not for good.
  for (const model of [...MODELS, ...MODELS]) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
        {
          method: "POST",
          signal: AbortSignal.timeout(12_000),
          headers: { "content-type": "application/json", "x-goog-api-key": apiKey },
          body: JSON.stringify({
            contents: [{ parts: [{ text }] }],
            generationConfig: {
              responseModalities: ["AUDIO"],
              speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: VOICE[role] } } },
            },
          }),
        },
      );
      if (res.status === 429 || res.status >= 500 || res.status === 404) {
        last = new TtsError(`${model} ${res.status}`, res.status);
        continue;
      }
      const json = (await res.json()) as {
        candidates?: {
          content?: { parts?: { inlineData?: { mimeType: string; data: string } }[] };
        }[];
        error?: { message?: string };
      };
      const audio = json.candidates?.[0]?.content?.parts?.find((p) => p.inlineData)?.inlineData;
      if (!res.ok || !audio)
        throw new TtsError(json.error?.message ?? `TTS failed (${res.status})`, res.status || 502);
      const wav = toWav(audio.mimeType, Buffer.from(audio.data, "base64"));
      if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value!);
      cache.set(key, wav);
      return wav;
    } catch (e) {
      last = e;
      if (e instanceof TtsError && e.status < 500 && e.status !== 429 && e.status !== 404) throw e;
    }
  }
  throw last instanceof TtsError ? last : new TtsError("All voice models are busy.", 503);
}
