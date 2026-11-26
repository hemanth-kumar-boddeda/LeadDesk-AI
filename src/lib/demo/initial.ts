import { DateTime } from "luxon";
import { computeAvailability } from "@/lib/domain/availability";
import { BUSINESS, SEED_SERVICES } from "@/lib/domain/business";
import { buildSeed } from "@/lib/domain/seed";
import { atClinicTime, dayLabel, toUtcIso } from "@/lib/domain/time";
import type { Appointment, Block } from "@/lib/domain/types";
import type { CalendarView, DemoData } from "./types";

export function calendarView(
  day: DateTime,
  now: DateTime,
  appointments: Appointment[],
  blocks: Block[],
): CalendarView {
  const hours = BUSINESS.hours[day.weekday] ?? { open: "10:00", close: "20:00" };
  const service = (id: string) => SEED_SERVICES.find((s) => s.id === id)?.name ?? "Appointment";
  const sameDay = (iso: string) => DateTime.fromISO(iso).setZone(day.zone).hasSame(day, "day");
  appointments = appointments.filter((a) => sameDay(a.startsAt));
  blocks = blocks.filter((b) => sameDay(b.startsAt));
  return {
    dayLabel: dayLabel(day, now),
    opensAt: toUtcIso(atClinicTime(day, hours.open)),
    closesAt: toUtcIso(atClinicTime(day, hours.close)),
    mode: "demo",
    events: [
      ...blocks.map((b) => ({
        id: b.id,
        title: b.label,
        startsAt: b.startsAt,
        endsAt: b.endsAt,
        kind: "block" as const,
      })),
      ...appointments
        .filter((a) => a.status === "confirmed")
        .map((a) => ({
          id: a.id,
          title: `${service(a.serviceId)} — ${a.customerName}`,
          startsAt: a.startsAt,
          endsAt: a.endsAt,
          kind: a.source === "leaddesk" ? ("new" as const) : ("appointment" as const),
        })),
    ],
  };
}

/** Fresh demo state: empty conversation, real seeded calendar for tomorrow. */
export function freshDemo(now: DateTime): DemoData {
  const { appointments, blocks } = buildSeed(now);
  return {
    channel: "whatsapp",
    messages: [],
    aiTyping: false,
    trace: [],
    lead: { status: "new" },
    availability: { slots: [], state: "idle" },
    calendar: calendarView(now.plus({ days: 1 }).startOf("day"), now, appointments, blocks),
    notices: [],
  };
}

/**
 * Dev-only UI preview of the finished journey (/demo?fixture=booked).
 * Slots come from the real engine; this only fills the panels for visual review.
 */
export function bookedFixture(now: DateTime): DemoData {
  const base = freshDemo(now);
  const day = now.plus({ days: 1 }).startOf("day");
  const { appointments, blocks } = buildSeed(now);
  const avail = computeAvailability({ day, durationMin: 30, appointments, blocks, now });
  const pick = avail.slots.find((s) => s.label === "4:30 PM") ?? avail.slots[0];
  const t = (min: number) => toUtcIso(now.plus({ seconds: min }));
  const booked: Appointment[] = pick
    ? [
        ...appointments,
        {
          id: "appt-new",
          serviceId: "cleaning",
          startsAt: pick.startsAt,
          endsAt: pick.endsAt,
          customerName: "Hemanth Kumar",
          customerPhone: "9876543210",
          status: "confirmed",
          source: "leaddesk",
        },
      ]
    : appointments;

  const steps: [string, DemoData["trace"][number]["tool"], DemoData["trace"][number]["status"]][] =
    [
      ["Incoming enquiry received", undefined, "complete"],
      ["Understanding intent…", undefined, "complete"],
      ["Service identified: Teeth Cleaning", "get_business_info", "complete"],
      ["Checking real-time availability…", "check_availability", "complete"],
      [`${avail.slots.length} slots available`, "check_availability", "complete"],
      ["Awaiting customer selection", undefined, "complete"],
      ["Customer selected 4:30 PM", undefined, "complete"],
      ["Collecting customer details…", undefined, "complete"],
      ["Validating booking details…", "create_booking", "complete"],
      ["Creating calendar event…", "create_booking", "complete"],
      ["Booking confirmed", "create_booking", "complete"],
      ["Lead status updated: Booked", undefined, "complete"],
      ["Owner notified", "notify_owner", "complete"],
    ];

  return {
    ...base,
    messages: [
      { id: "m1", role: "customer", text: "Hi, do you have teeth cleaning tomorrow?", at: t(0) },
      {
        id: "m2",
        role: "ai",
        text: `Yes. Tomorrow I have ${avail.slots.map((s) => s.label).join(" and ")} available. Which works better?`,
        at: t(4),
      },
      { id: "m3", role: "customer", text: "4:30 PM works.", at: t(9) },
      {
        id: "m4",
        role: "ai",
        text: "Great. Please share your name and mobile number to confirm the appointment.",
        at: t(12),
      },
      { id: "m5", role: "customer", text: "Hemanth Kumar, 9876543210.", at: t(18) },
      {
        id: "m6",
        role: "ai",
        text: "Booked. Your Teeth Cleaning appointment is tomorrow at 4:30 PM. I've added it to the clinic calendar and notified the team.",
        at: t(23),
      },
    ],
    trace: steps.map(([label, tool, status], i) => ({
      id: `s${i}`,
      label,
      tool,
      status,
      at: t(i * 2),
    })),
    lead: {
      id: "LD-2041",
      name: "Hemanth Kumar",
      phone: "9876543210",
      service: "Teeth Cleaning",
      intent: "Book appointment",
      urgency: "Normal",
      status: "booked",
    },
    availability: {
      dateLabel: base.calendar.dayLabel,
      durationMin: 30,
      slots: avail.slots,
      selected: pick?.startsAt,
      state: "confirmed",
    },
    calendar: calendarView(day, now, booked, blocks),
    notices: [
      {
        id: "n1",
        title: "New booking",
        body: "Teeth Cleaning — Hemanth Kumar · Tomorrow 4:30 PM",
        at: t(24),
        tone: "success",
      },
    ],
  };
}
