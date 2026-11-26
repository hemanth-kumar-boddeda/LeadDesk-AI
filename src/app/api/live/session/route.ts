import { jsonError, rateLimit } from "@/lib/server/http";
import { createLiveSession, LiveError } from "@/lib/server/live";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// a reply on the free model tier can take 10-30 s; the default serverless limit would cut it off
export const maxDuration = 60;

/** Starts a live call: returns a lead id and a locked, one-use token for the browser. */
export async function POST(req: Request) {
  if (!rateLimit(req, 12, "live-session"))
    return jsonError(429, "rate_limited", "Too many calls started. Please wait a moment.");
  try {
    return Response.json(await createLiveSession());
  } catch (e) {
    const status = e instanceof LiveError ? e.status : 502;
    return jsonError(status, "live_unavailable", (e as Error).message);
  }
}
