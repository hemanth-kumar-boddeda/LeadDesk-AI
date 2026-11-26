import "server-only";
import type { Concern, LeadStatus, Mood } from "@/lib/domain/leads";
import type { Channel, Db } from "./db";

export interface LeadRow {
  id: string;
  name: string | null;
  phone: string | null;
  channel: Channel;
  service: string | null;
  status: LeadStatus;
  aiPaused: boolean;
  moodStart: Mood | null;
  mood: Mood | null;
  concerns: Concern[];
  appointmentAt: string | null;
  lastMessage: { role: string; text: string; at: string } | null;
  updatedAt: string;
}

/** Owner-facing lead summaries, most recently active first. */
export function leadRows(
  db: Db,
  filter: { status?: LeadStatus; channel?: Channel } = {},
): LeadRow[] {
  return db.leads
    .filter(
      (l) =>
        (!filter.status || l.status === filter.status) &&
        (!filter.channel || l.channel === filter.channel),
    )
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .map((l) => {
      const appt = db.appointments.find(
        (a) => a.id === l.appointmentId && a.status === "confirmed",
      );
      const last = l.messages.at(-1);
      return {
        id: l.id,
        name: l.name ?? null,
        phone: l.phone ?? null,
        channel: l.channel,
        service: db.services.find((s) => s.id === l.serviceId)?.name ?? null,
        status: l.status,
        aiPaused: l.aiPaused,
        moodStart: l.moodStart ?? null,
        mood: l.mood ?? null,
        concerns: l.concerns ?? [],
        appointmentAt: appt?.startsAt ?? null,
        lastMessage: last ? { role: last.role, text: last.text, at: last.at } : null,
        updatedAt: l.updatedAt,
      };
    });
}
