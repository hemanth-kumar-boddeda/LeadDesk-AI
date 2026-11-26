import { z } from "zod";
import { jsonError, leadIdSchema, parseJson, rateLimit } from "@/lib/server/http";
import { LiveError, saveLiveMessage } from "@/lib/server/live";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Body = z.strictObject({
  leadId: leadIdSchema,
  role: z.enum(["customer", "ai"]),
  text: z.string().trim().min(1).max(1000),
});

export async function POST(req: Request) {
  if (!rateLimit(req, 240, "live-message"))
    return jsonError(429, "rate_limited", "Too many requests.");
  const body = await parseJson(req, Body);
  if (!body.ok) return body.res;
  try {
    return Response.json({
      message: await saveLiveMessage(body.data.leadId, body.data.role, body.data.text),
    });
  } catch (e) {
    const status = e instanceof LiveError ? e.status : 500;
    return jsonError(status, "save_failed", (e as Error).message);
  }
}
