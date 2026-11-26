import { z } from "zod";
import { SCENARIOS } from "@/lib/demo/script";
import { runAgentTurn } from "@/lib/server/agent";
import { readDb } from "@/lib/server/db";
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
  channel: channelSchema.default("whatsapp"),
  scenario: z.enum(["booking", "hesitant", "telugu", "hindi"]).default("booking"),
});

export async function POST(req: Request) {
  if (!rateLimit(req))
    return jsonError(429, "rate_limited", "Too many messages. Please wait a moment.");
  const body = await parseJson(req, Body);
  if (!body.ok) return body.res;
  const { leadId, channel, scenario } = body.data;

  const lead = leadId ? (await readDb()).leads.find((l) => l.id === leadId) : undefined;
  const sent = lead?.messages.filter((m) => m.role === "customer").length ?? 0;
  const text = SCENARIOS[scenario].lines[sent];
  if (!text)
    return jsonError(
      409,
      "script_finished",
      "The scripted conversation is complete. Reset the demo to start again.",
    );
  return sseStream((emit) => runAgentTurn({ leadId: lead?.id, text, channel, emit }));
}
