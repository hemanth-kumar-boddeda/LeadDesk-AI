import "server-only";
import { z } from "zod";
import type { AgentEvent } from "./agent";

// ponytail: in-memory fixed window per IP; resets on restart and is per-process. Use Redis/Upstash when hosted.
const WINDOW_MS = 60_000;
const store = globalThis as typeof globalThis & {
  __leaddeskRateHits?: Map<string, { start: number; count: number }>;
};
const hits = (store.__leaddeskRateHits ??= new Map());

export function rateLimit(
  req: Request,
  limit = Number(process.env.CHAT_RATE_LIMIT_PER_MIN ?? 30),
  /** Separate counters per feature, so voice requests don't use up the chat limit. */
  bucket = "chat",
): boolean {
  const ip =
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    req.headers.get("x-real-ip") ||
    "local";
  const key = `${bucket}:${ip}`;
  const now = Date.now();
  const entry = hits.get(key);
  if (!entry || now - entry.start > WINDOW_MS) {
    hits.set(key, { start: now, count: 1 });
    return true;
  }
  entry.count += 1;
  return entry.count <= limit;
}

export function jsonError(status: number, error: string, message: string) {
  return Response.json({ error, message }, { status });
}

export async function parseJson<T extends z.ZodType>(
  req: Request,
  schema: T,
): Promise<{ ok: true; data: z.infer<T> } | { ok: false; res: Response }> {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return { ok: false, res: jsonError(400, "invalid_json", "Body must be JSON.") };
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return {
      ok: false,
      res: jsonError(
        400,
        "invalid_request",
        parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "),
      ),
    };
  }
  return { ok: true, data: parsed.data };
}

/** Server-sent events stream fed by an agent turn. */
export function sseStream(run: (emit: (e: AgentEvent) => void) => Promise<void>): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let closed = false;
      const emit = (e: AgentEvent) => {
        if (!closed) controller.enqueue(encoder.encode(`data: ${JSON.stringify(e)}\n\n`));
      };
      try {
        await run(emit);
      } catch (e) {
        console.error("[sse]", e);
        emit({ type: "owner_error", message: "The chat handler failed unexpectedly." });
        emit({ type: "done" });
      } finally {
        closed = true;
        controller.close();
      }
    },
  });
  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}

export const leadIdSchema = z.string().regex(/^LD-\d{1,8}$/);
export const channelSchema = z.enum(["website", "whatsapp", "instagram", "phone"]);
