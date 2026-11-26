import { z } from "zod";
import { runAgentTurn } from "@/lib/server/agent";
import {
  channelSchema,
  jsonError,
  leadIdSchema,
  parseJson,
  rateLimit,
  sseStream,
} from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// a reply on the free model tier can take 10-30 s; the default serverless limit would cut it off
export const maxDuration = 60;

const Body = z.strictObject({
  leadId: leadIdSchema.optional(),
  text: z.string().trim().min(1).max(1000),
  channel: channelSchema.default("whatsapp"),
});

export async function POST(req: Request) {
  if (!rateLimit(req))
    return jsonError(429, "rate_limited", "Too many messages. Please wait a moment.");
  const body = await parseJson(req, Body);
  if (!body.ok) return body.res;
  return sseStream((emit) => runAgentTurn({ ...body.data, emit }));
}
