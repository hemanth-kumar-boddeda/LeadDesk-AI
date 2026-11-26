import "server-only";
import { DateTime } from "luxon";
import { BUSINESS } from "@/lib/domain/business";
import { CLINIC_TZ, toUtcIso } from "@/lib/domain/time";
import type { Appointment, Block } from "@/lib/domain/types";
import type { Db } from "./db";
import {
  createEvent,
  deleteEvent,
  freeBusy,
  googleConnected,
  updateEvent,
  type EventInput,
} from "./google";
import { notifyOwner } from "./owner";

export type CalendarMode = "demo" | "google";

/** Google mode needs both the owner's choice and a live connection; otherwise the demo calendar. */
export async function calendarMode(db: Db): Promise<CalendarMode> {
  return db.settings.calendarMode === "google" && (await googleConnected()) ? "google" : "demo";
}

/** Busy intervals from Google for one clinic day, as UTC ISO pairs. Throws CalendarError. */
async function googleBusy(day: DateTime) {
  const start = day.setZone(CLINIC_TZ).startOf("day");
  const busy = await freeBusy(toUtcIso(start), toUtcIso(start.plus({ days: 1 })));
  return busy.map((b) => ({
    start: toUtcIso(DateTime.fromISO(b.start)),
    end: toUtcIso(DateTime.fromISO(b.end)),
  }));
}

/**
 * What the availability engine should treat as taken on a day.
 *  - demo:   the seeded demo calendar plus every stored booking.
 *  - google: Google free/busy (padded by the booking buffer, since those are real appointments)
 *            plus bookings made here, so a just-created event never races its own sync.
 * Throws CalendarError when Google can't be read: callers must not offer unverified slots.
 */
export async function availabilityInputs(
  db: Db,
  day: DateTime,
  /** Ignore this booking (and its own Google event) — used when rescheduling it. */
  exclude?: Appointment,
): Promise<{ appointments: Appointment[]; blocks: Block[]; mode: CalendarMode }> {
  const mode = await calendarMode(db);
  const others = db.appointments.filter((a) => a.id !== exclude?.id);
  if (mode === "demo") return { appointments: others, blocks: db.blocks, mode };
  const busy = (await googleBusy(day)).filter(
    (b) => !(exclude && b.start === exclude.startsAt && b.end === exclude.endsAt),
  );
  const pad = BUSINESS.bufferMin;
  return {
    mode,
    appointments: others.filter((a) => a.source !== "seed"),
    blocks: busy.map((b, i) => ({
      id: `gcal-${i}`,
      startsAt: toUtcIso(DateTime.fromISO(b.start).minus({ minutes: pad })),
      endsAt: toUtcIso(DateTime.fromISO(b.end).plus({ minutes: pad })),
      label: "Busy (Google Calendar)",
    })),
  };
}

/** Busy blocks for the calendar card, minus those that are our own bookings. */
export async function googleDisplayBlocks(db: Db, day: DateTime): Promise<Block[]> {
  const ours = new Set(
    db.appointments.filter((a) => a.status === "confirmed").map((a) => `${a.startsAt}|${a.endsAt}`),
  );
  return (await googleBusy(day))
    .filter((b) => !ours.has(`${b.start}|${b.end}`))
    .map((b, i) => ({ id: `gcal-${i}`, startsAt: b.start, endsAt: b.end, label: "Busy" }));
}

function eventFor(db: Db, a: Appointment): EventInput {
  const service = db.services.find((s) => s.id === a.serviceId)?.name ?? "Appointment";
  return {
    summary: `${service} — ${a.customerName}`,
    description: [
      `Booked by LeadDesk AI for ${BUSINESS.name}.`,
      `Phone: ${a.customerPhone}`,
      a.leadId && `Lead: ${a.leadId}`,
      a.notes && `Notes: ${a.notes}`,
    ]
      .filter(Boolean)
      .join("\n"),
    startsAt: a.startsAt,
    endsAt: a.endsAt,
  };
}

function syncFailed(db: Db, now: DateTime, a: Appointment, action: string, e: unknown) {
  a.googleSyncError = (e as Error).message;
  notifyOwner(db, now, {
    leadId: a.leadId,
    eventType: `google_sync_${action}`,
    title: "Google Calendar sync failed",
    message: `${a.customerName}'s booking is saved in LeadDesk but could not be ${action} in Google Calendar. Add it manually.`,
    tone: "danger",
  });
}

type SyncAction = "created" | "updated" | "cancelled";

/**
 * Mirrors a booking change to Google when Google mode is on. Never throws: the LeadDesk
 * booking stands and the owner is told to fix the calendar by hand.
 */
export async function syncToGoogle(
  db: Db,
  now: DateTime,
  a: Appointment,
  action: SyncAction,
): Promise<void> {
  if ((await calendarMode(db)) !== "google") return;
  try {
    if (action === "created") a.googleEventId = await createEvent(eventFor(db, a));
    else if (action === "updated" && a.googleEventId)
      await updateEvent(a.googleEventId, eventFor(db, a));
    else if (action === "updated") a.googleEventId = await createEvent(eventFor(db, a));
    else if (a.googleEventId) await deleteEvent(a.googleEventId);
    a.googleSyncError = undefined;
  } catch (e) {
    syncFailed(
      db,
      now,
      a,
      action === "created" ? "added" : action === "updated" ? "updated" : "removed",
      e,
    );
  }
}
