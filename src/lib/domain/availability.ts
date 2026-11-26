import { DateTime, Interval } from "luxon";
import { BUSINESS } from "./business";
import { atClinicTime, CLINIC_TZ, clinicTimeLabel, toUtcIso } from "./time";
import type { Appointment, Block, Slot } from "./types";

export interface AvailabilityInput {
  /** Start of the requested clinic day. */
  day: DateTime;
  durationMin: number;
  appointments: Appointment[];
  blocks: Block[];
  now: DateTime;
  /** "HH:mm" clinic time; results are ordered by closeness to it. */
  preferredTime?: string;
  max?: number;
  bufferMin?: number;
  gridMin?: number;
  hours?: typeof BUSINESS.hours;
  /** Minimum notice for same-day bookings. */
  minLeadMin?: number;
}

export type AvailabilityResult =
  | { open: true; slots: Slot[]; totalOpen: number }
  | { open: false; slots: []; totalOpen: 0; reason: "closed" | "past" };

const iv = (s: string, e: string) =>
  Interval.fromDateTimes(DateTime.fromISO(s), DateTime.fromISO(e));

/** True when [start, end) clashes with any confirmed appointment (with buffer) or block. */
export function hasConflict(
  start: DateTime,
  end: DateTime,
  appointments: Appointment[],
  blocks: Block[],
  bufferMin: number = BUSINESS.bufferMin,
): boolean {
  const padded = Interval.fromDateTimes(
    start.minus({ minutes: bufferMin }),
    end.plus({ minutes: bufferMin }),
  );
  const exact = Interval.fromDateTimes(start, end);
  return (
    appointments.some(
      (a) => a.status === "confirmed" && padded.overlaps(iv(a.startsAt, a.endsAt)),
    ) || blocks.some((b) => exact.overlaps(iv(b.startsAt, b.endsAt)))
  );
}

/** Every slot on the day that fits hours, buffer, appointments, blocks and lead time. */
export function computeAvailability(input: AvailabilityInput): AvailabilityResult {
  const {
    day,
    durationMin,
    appointments,
    blocks,
    now,
    preferredTime,
    max = 3,
    bufferMin = BUSINESS.bufferMin,
    gridMin = BUSINESS.slotGridMin,
    hours = BUSINESS.hours,
    minLeadMin = 30,
  } = input;

  const local = day.setZone(CLINIC_TZ).startOf("day");
  const todayHours = hours[local.weekday];
  if (!todayHours) return { open: false, slots: [], totalOpen: 0, reason: "closed" };
  if (local < now.setZone(CLINIC_TZ).startOf("day"))
    return { open: false, slots: [], totalOpen: 0, reason: "past" };

  const open = atClinicTime(local, todayHours.open);
  const close = atClinicTime(local, todayHours.close);
  const earliest = now.plus({ minutes: minLeadMin });

  const all: Slot[] = [];
  for (
    let start = open;
    start.plus({ minutes: durationMin }) <= close;
    start = start.plus({ minutes: gridMin })
  ) {
    const end = start.plus({ minutes: durationMin });
    if (start < earliest) continue;
    if (hasConflict(start, end, appointments, blocks, bufferMin)) continue;
    all.push({
      startsAt: toUtcIso(start),
      endsAt: toUtcIso(end),
      label: clinicTimeLabel(toUtcIso(start)),
    });
  }

  let ordered = all;
  if (preferredTime) {
    const target = atClinicTime(local, preferredTime).toMillis();
    ordered = [...all].sort(
      (a, b) =>
        Math.abs(DateTime.fromISO(a.startsAt).toMillis() - target) -
        Math.abs(DateTime.fromISO(b.startsAt).toMillis() - target),
    );
  }

  return { open: true, slots: ordered.slice(0, max), totalOpen: all.length };
}
