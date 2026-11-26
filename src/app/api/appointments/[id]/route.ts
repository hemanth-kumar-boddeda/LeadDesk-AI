import { DateTime } from "luxon";
import { z } from "zod";
import { computeAvailability } from "@/lib/domain/availability";
import { CLINIC_TZ, clinicNow } from "@/lib/domain/time";
import { availabilityInputs, syncToGoogle } from "@/lib/server/calendar";
import { audit, withDb } from "@/lib/server/db";
import { CalendarError } from "@/lib/server/google";
import { parseJson } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Body = z.union([
  z.strictObject({ status: z.literal("cancelled") }),
  z.strictObject({ starts_at: z.string().min(1).max(40) }),
]);

type Outcome = { status: number; body: Record<string, unknown> };

/** Cancel or reschedule. Changes are re-checked against the calendar and mirrored to Google. */
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = await parseJson(req, Body);
  if (!body.ok) return body.res;

  const out = await withDb(async (db): Promise<Outcome> => {
    const now = clinicNow();
    const a = db.appointments.find((x) => x.id === id);
    if (!a) return { status: 404, body: { error: "not_found", message: "Appointment not found." } };
    if (a.status === "cancelled")
      return {
        status: 409,
        body: { error: "already_cancelled", message: "This appointment is already cancelled." },
      };

    if ("status" in body.data) {
      a.status = "cancelled";
      await syncToGoogle(db, now, a, "cancelled");
      audit(db, now, "booking.cancelled", { leadId: a.leadId, appointmentId: a.id });
      return { status: 200, body: { appointment: a } };
    }

    const start = DateTime.fromISO(body.data.starts_at, { setZone: true });
    if (!start.isValid)
      return {
        status: 400,
        body: { error: "invalid_time", message: "starts_at must be an ISO timestamp." },
      };
    const service = db.services.find((s) => s.id === a.serviceId)!;
    const day = start.setZone(CLINIC_TZ).startOf("day");
    let inputs;
    try {
      inputs = await availabilityInputs(db, day, a);
    } catch (e) {
      if (e instanceof CalendarError)
        return { status: 503, body: { error: "calendar_unavailable", message: e.message } };
      throw e;
    }
    const open = computeAvailability({
      day,
      durationMin: service.durationMin,
      ...inputs,
      now,
      max: Number.POSITIVE_INFINITY,
    });
    const slot = open.slots.find(
      (s) => DateTime.fromISO(s.startsAt).toMillis() === start.toMillis(),
    );
    if (!slot)
      return {
        status: 409,
        body: { error: "slot_unavailable", message: "That time is not available." },
      };

    const from = a.startsAt;
    a.startsAt = slot.startsAt;
    a.endsAt = slot.endsAt;
    await syncToGoogle(db, now, a, "updated");
    audit(db, now, "booking.rescheduled", {
      leadId: a.leadId,
      appointmentId: a.id,
      detail: `${from} → ${slot.startsAt}`,
    });
    return { status: 200, body: { appointment: a } };
  });
  return Response.json(out.body, { status: out.status });
}
