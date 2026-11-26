import type { DateTime } from "luxon";
import { atClinicTime, clinicNow, toUtcIso } from "./time";
import type { Appointment, Block } from "./types";

/**
 * Seed for the demo day (tomorrow, clinic time).
 *
 * The three appointments are the ones in the brief. The blocked time is staff time
 * (sterilisation, lunch, procedures, training) and is why a 30-minute cleaning has
 * exactly two genuine openings: 12:00 PM and 4:30 PM. The engine computes those; nothing
 * here lists them.
 */
export function buildSeed(now: DateTime = clinicNow()): {
  appointments: Appointment[];
  blocks: Block[];
} {
  const day = now.plus({ days: 1 }).startOf("day");
  const span = (from: string, to: string) => ({
    startsAt: toUtcIso(atClinicTime(day, from)),
    endsAt: toUtcIso(atClinicTime(day, to)),
  });

  const appointments: Appointment[] = [
    {
      id: "seed-appt-1",
      serviceId: "cleaning" as const,
      ...span("11:00", "11:30"),
      customerName: "Priya Sharma",
      customerPhone: "9849012345",
    },
    {
      id: "seed-appt-2",
      serviceId: "root-canal-consult" as const,
      ...span("14:00", "14:30"),
      customerName: "Arjun Reddy",
      customerPhone: "9701234567",
    },
    {
      id: "seed-appt-3",
      serviceId: "cleaning" as const,
      ...span("18:30", "19:00"),
      customerName: "Lakshmi Iyer",
      customerPhone: "9912345678",
    },
  ].map((a) => ({ ...a, status: "confirmed" as const, source: "seed" as const }));

  const blocks: Block[] = [
    { id: "seed-block-1", ...span("10:00", "11:00"), label: "Morning sterilisation & setup" },
    { id: "seed-block-2", ...span("12:30", "13:45"), label: "Lunch break" },
    { id: "seed-block-3", ...span("15:00", "16:30"), label: "Dr. Rao — surgical procedure" },
    { id: "seed-block-4", ...span("17:00", "18:15"), label: "Staff training" },
    { id: "seed-block-5", ...span("19:15", "20:00"), label: "Close-down sterilisation" },
  ];

  return { appointments, blocks };
}
