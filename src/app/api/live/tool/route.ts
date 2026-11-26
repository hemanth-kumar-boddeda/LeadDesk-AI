import { z } from "zod";
import { jsonError, leadIdSchema, parseJson, rateLimit } from "@/lib/server/http";
import { LiveError, runLiveTool } from "@/lib/server/live";
import { schemas } from "@/lib/server/tools";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// a reply on the free model tier can take 10-30 s; the default serverless limit would cut it off
export const maxDuration = 60;

const Body = z.strictObject({
  leadId: leadIdSchema,
  name: z.enum(Object.keys(schemas) as [keyof typeof schemas, ...(keyof typeof schemas)[]]),
  args: z.record(z.string(), z.unknown()).default({}),
});

/** A tool the live voice model asked for. Validated and run server-side like any agent tool. */
export async function POST(req: Request) {
  if (!rateLimit(req, 120, "live-tool"))
    return jsonError(429, "rate_limited", "Too many requests.");
  const body = await parseJson(req, Body);
  if (!body.ok) return body.res;
  try {
    return Response.json(await runLiveTool(body.data.leadId, body.data.name, body.data.args));
  } catch (e) {
    const status = e instanceof LiveError ? e.status : 500;
    return jsonError(status, "tool_failed", (e as Error).message);
  }
}
