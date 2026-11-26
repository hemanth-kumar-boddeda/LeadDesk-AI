import { DateTime } from "luxon";

export const CLINIC_TZ = "Asia/Kolkata";

const BOOT_MS = Date.now();

/**
 * Clinic "now". DEMO_NOW (ISO) pins the starting moment for recordings and tests; the clock
 * still ticks from there so timestamps move during a demo.
 */
export function clinicNow(): DateTime {
  const pinned = process.env.DEMO_NOW;
  const now = pinned
    ? DateTime.fromISO(pinned).plus({ milliseconds: Date.now() - BOOT_MS })
    : DateTime.now();
  if (!now.isValid) throw new Error(`Invalid DEMO_NOW: ${pinned}`);
  return now.setZone(CLINIC_TZ);
}

/**
 * Resolves "today", "tomorrow" or YYYY-MM-DD to the start of that clinic day.
 * Returns null for anything else.
 */
export function resolveClinicDate(input: string, now: DateTime = clinicNow()): DateTime | null {
  const v = input.trim().toLowerCase();
  if (v === "today") return now.startOf("day");
  if (v === "tomorrow") return now.plus({ days: 1 }).startOf("day");
  const d = DateTime.fromISO(v, { zone: CLINIC_TZ });
  return d.isValid && /^\d{4}-\d{2}-\d{2}$/.test(v) ? d.startOf("day") : null;
}

/** Clinic-local wall time on a day → UTC ISO. */
export function atClinicTime(day: DateTime, hhmm: string): DateTime {
  const [h = 0, m = 0] = hhmm.split(":").map(Number);
  return day.setZone(CLINIC_TZ).set({ hour: h, minute: m, second: 0, millisecond: 0 });
}

export function toUtcIso(dt: DateTime): string {
  return dt.toUTC().toISO({ suppressMilliseconds: true })!;
}

export function clinicTimeLabel(iso: string): string {
  return DateTime.fromISO(iso).setZone(CLINIC_TZ).toFormat("h:mm a");
}

/** "Tomorrow · Fri, 27 Nov", "Today · …" or just "Mon, 30 Nov". */
export function dayLabel(day: DateTime, now: DateTime = clinicNow()): string {
  const d = day.setZone(CLINIC_TZ);
  const n = now.setZone(CLINIC_TZ);
  const rel = d.hasSame(n, "day")
    ? "Today"
    : d.hasSame(n.plus({ days: 1 }), "day")
      ? "Tomorrow"
      : null;
  const date = d.toFormat("ccc, d LLL");
  return rel ? `${rel} · ${date}` : date;
}
