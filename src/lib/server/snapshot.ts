import "server-only";
import type { DateTime } from "luxon";
import { calendarView } from "@/lib/demo/initial";
import type { CalendarView, DemoData, LeadView, Notice } from "@/lib/demo/types";
import { clinicNow } from "@/lib/domain/time";
import { calendarMode, googleDisplayBlocks } from "./calendar";
import { googleConnected } from "./google";
import type { Db, Lead, OwnerNotification } from "./db";

export function leadView(db: Db, lead: Lead): LeadView {
  return {
    id: lead.id,
    name: lead.name,
    phone: lead.phone,
    service: db.services.find((s) => s.id === lead.serviceId)?.name,
    intent: lead.intent,
    urgency: lead.urgency,
    moodStart: lead.moodStart,
    mood: lead.mood,
    concerns: lead.concerns,
    status: lead.status,
  };
}

/** Tomorrow's calendar card for /demo. */
export async function calendarSnapshot(db: Db, now: DateTime): Promise<CalendarView> {
  return calendarDayView(db, now.plus({ days: 1 }).startOf("day"), now);
}

/** One clinic day's calendar. Google mode shows real busy time; on a Google error, the stored view. */
export async function calendarDayView(db: Db, day: DateTime, now: DateTime): Promise<CalendarView> {
  const connected = await googleConnected();
  if ((await calendarMode(db)) === "google") {
    try {
      const blocks = await googleDisplayBlocks(db, day);
      const ours = db.appointments.filter((a) => a.source !== "seed");
      return { ...calendarView(day, now, ours, blocks), mode: "google", connected };
    } catch (e) {
      console.error("[calendar] Google view failed", e);
    }
  }
  return { ...calendarView(day, now, db.appointments, db.blocks), mode: "demo", connected };
}

export const noticeView = (n: OwnerNotification): Notice => ({
  id: n.id,
  title: n.title,
  body: n.message,
  at: n.at,
  tone: n.tone,
});

/** What /demo shows on load or reset: a new conversation against the live calendar. */
export async function demoSnapshot(db: Db, now: DateTime = clinicNow()): Promise<DemoData> {
  return {
    channel: "whatsapp",
    messages: [],
    aiTyping: false,
    trace: [],
    lead: { status: "new" },
    availability: { slots: [], state: "idle" },
    calendar: await calendarSnapshot(db, now),
    notices: [],
  };
}
