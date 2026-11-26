import "server-only";
import type { DateTime } from "luxon";
import { z } from "zod";
import { clinicNow } from "@/lib/domain/time";
import { withDb, type Db, type Lead } from "./db";
import { jsonError, leadIdSchema, parseJson } from "./http";
import { leadView } from "./snapshot";

/** Shared shape for owner actions on one lead: validate, lock, act, return the updated lead. */
export async function leadAction<T extends z.ZodRawShape>(
  req: Request,
  extra: T,
  act: (db: Db, now: DateTime, lead: Lead, body: z.infer<z.ZodObject<T>>) => unknown,
) {
  const body = await parseJson(req, z.strictObject({ leadId: leadIdSchema, ...extra }));
  if (!body.ok) return body.res;
  const result = await withDb((db) => {
    const { leadId } = body.data as { leadId: string };
    const lead = db.leads.find((l) => l.id === leadId);
    if (!lead) return null;
    const out = act(db, clinicNow(), lead, body.data as never);
    return {
      lead: leadView(db, lead),
      aiPaused: lead.aiPaused,
      result: out ?? null,
      messages: lead.messages,
    };
  });
  return result ? Response.json(result) : jsonError(404, "not_found", "Lead not found.");
}
