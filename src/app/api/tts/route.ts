import { z } from "zod";
import { jsonError, parseJson, rateLimit } from "@/lib/server/http";
import { synthesize, TtsError } from "@/lib/server/tts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// a reply on the free model tier can take 10-30 s; the default serverless limit would cut it off
export const maxDuration = 60;

const Body = z.strictObject({
  text: z.string().trim().min(1).max(400),
  role: z.enum(["receptionist", "caller"]),
});

/** Spoken audio (WAV) for one line of the phone demo. The client falls back to browser voices on any error. */
export async function POST(req: Request) {
  if (!rateLimit(req, Number(process.env.TTS_RATE_LIMIT_PER_MIN ?? 150), "tts"))
    return jsonError(429, "rate_limited", "Too many voice requests.");
  const body = await parseJson(req, Body);
  if (!body.ok) return body.res;
  try {
    const wav = await synthesize(body.data.text, body.data.role);
    return new Response(new Uint8Array(wav), {
      headers: { "content-type": "audio/wav", "cache-control": "no-store" },
    });
  } catch (e) {
    const status = e instanceof TtsError ? e.status : 502;
    return jsonError(
      status >= 400 && status < 600 ? status : 502,
      "tts_failed",
      (e as Error).message,
    );
  }
}
