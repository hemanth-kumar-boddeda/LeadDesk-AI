import { activeProvider, defaultClient } from "@/lib/server/agent";
import { resetDb } from "@/lib/server/db";
import { warmGemini } from "@/lib/server/gemini";
import { demoSnapshot } from "@/lib/server/snapshot";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// a reply on the free model tier can take 10-30 s; the default serverless limit would cut it off
export const maxDuration = 60;

/** Reseeds the demo calendar and returns a fresh /demo state. */
export async function POST() {
  const db = await resetDb();
  // Pick a responsive Gemini model now, so the first message of the take isn't the one that waits.
  const client = activeProvider() === "gemini" ? defaultClient() : null;
  // Runs in the background; reset returns immediately.
  if (client) void warmGemini(client);
  return Response.json(await demoSnapshot(db));
}
