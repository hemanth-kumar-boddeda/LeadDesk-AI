import { z } from "zod";
import { createLead, readDb, withDb } from "@/lib/server/db";
import { channelSchema, jsonError, parseJson } from "@/lib/server/http";
import { runTool, schemas } from "@/lib/server/tools";
import { clinicNow } from "@/lib/domain/time";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const db = await readDb();
  const name = (id: string) => db.services.find((s) => s.id === id)?.name ?? id;
  const appointments = [...db.appointments]
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
    .map((a) => ({ ...a, serviceName: name(a.serviceId) }));
  return Response.json({ appointments });
}

const Body = schemas.create_booking.extend({ channel: channelSchema.default("website") });

/**
 * Owner-created booking. Requires an Idempotency-Key header: a retried request maps to the same
 * lead, and create_booking's own idempotency then returns the existing appointment.
 */
export async function POST(req: Request) {
  const key = req.headers.get("idempotency-key")?.trim();
  if (!key || !/^[\w-]{8,100}$/.test(key))
    return jsonError(
      400,
      "idempotency_key_required",
      "Send an Idempotency-Key header (8-100 letters, digits, - or _).",
    );
  const body = await parseJson(req, Body);
  if (!body.ok) return body.res;
  const { channel, ...input } = body.data;

  const leadId = await withDb((db) => {
    const mapped = db.idempotency[`req:${key}`];
    if (mapped) return mapped;
    const lead = createLead(db, clinicNow(), channel);
    db.idempotency[`req:${key}`] = lead.id;
    return lead.id;
  });

  const r = await runTool(
    "create_booking",
    input satisfies z.infer<typeof schemas.create_booking>,
    { leadId, now: clinicNow() },
  );
  if (r.ok)
    return Response.json(
      { ...r.data, lead_id: leadId },
      { status: r.data.idempotent_replay ? 200 : 201 },
    );
  const status =
    r.error === "slot_unavailable"
      ? 409
      : r.error === "calendar_unavailable"
        ? 503
        : r.error === "internal_error"
          ? 500
          : 400;
  return Response.json({ error: r.error, message: r.message, ...r.data }, { status });
}
