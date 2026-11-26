import { jsonError, rateLimit } from "@/lib/server/http";
import { SttError, transcribe } from "@/lib/server/stt";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// a reply on the free model tier can take 10-30 s; the default serverless limit would cut it off
export const maxDuration = 60;

const MAX_BYTES = 2_500_000; // ~75 s of 16 kHz mono PCM

/** Body: raw audio/wav. Returns { text }. Nothing is stored. */
export async function POST(req: Request) {
  if (!rateLimit(req, Number(process.env.STT_RATE_LIMIT_PER_MIN ?? 40), "stt")) {
    return jsonError(429, "rate_limited", "Too many voice requests.");
  }
  const type = req.headers.get("content-type") ?? "";
  if (!type.startsWith("audio/wav")) return jsonError(415, "unsupported", "Send audio/wav.");
  const buf = Buffer.from(await req.arrayBuffer());
  if (buf.length < 1000) return Response.json({ text: "" });
  if (buf.length > MAX_BYTES) return jsonError(413, "too_large", "Audio is too long.");
  try {
    return Response.json({ text: await transcribe(buf) });
  } catch (e) {
    const status = e instanceof SttError ? e.status : 502;
    return jsonError(
      status >= 400 && status < 600 ? status : 502,
      "stt_failed",
      (e as Error).message,
    );
  }
}
