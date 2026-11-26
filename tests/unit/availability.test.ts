import { DateTime, Interval } from "luxon";
import { describe, expect, it } from "vitest";
import { computeAvailability, hasConflict } from "@/lib/domain/availability";
import { BUSINESS, findService, SEED_SERVICES } from "@/lib/domain/business";
import { buildSeed } from "@/lib/domain/seed";
import { atClinicTime, CLINIC_TZ } from "@/lib/domain/time";
import type { Appointment, Block } from "@/lib/domain/types";

// Thu 26 Nov 2026, 10:54 IST → tomorrow is Friday (open).
const NOW = DateTime.fromISO("2026-11-26T10:54:00", { zone: CLINIC_TZ });
const TOMORROW = NOW.plus({ days: 1 }).startOf("day");
const seed = buildSeed(NOW);

const run = (over: Partial<Parameters<typeof computeAvailability>[0]> = {}) =>
  computeAvailability({
    day: TOMORROW,
    durationMin: 30,
    appointments: seed.appointments,
    blocks: seed.blocks,
    now: NOW,
    ...over,
  });

const labels = (r: ReturnType<typeof run>) => r.slots.map((s) => s.label);

describe("demo scenario", () => {
  it("offers exactly 12:00 PM and 4:30 PM for a 30-minute cleaning tomorrow", () => {
    const r = run();
    expect(r.open).toBe(true);
    expect(labels(r)).toEqual(["12:00 PM", "4:30 PM"]);
    expect(r.totalOpen).toBe(2);
  });

  it("stores slots in UTC (4:30 PM IST = 11:00Z)", () => {
    expect(run().slots[1]?.startsAt).toBe("2026-11-27T11:00:00Z");
  });

  it("never returns a slot that overlaps an appointment (with buffer) or a block", () => {
    for (const durationMin of [20, 30, 45]) {
      for (const slot of run({ durationMin, max: 100 }).slots) {
        const s = DateTime.fromISO(slot.startsAt);
        const e = DateTime.fromISO(slot.endsAt);
        expect(hasConflict(s, e, seed.appointments, seed.blocks)).toBe(false);
      }
    }
  });

  it("has no 45-minute whitening slot tomorrow", () => {
    expect(run({ durationMin: 45 }).slots).toEqual([]);
  });
});

describe("buffer", () => {
  const appts = seed.appointments; // no blocks: buffer is the only constraint
  it("rejects a slot that starts right when an appointment ends", () => {
    // 11:00–11:30 booked → 11:30 start has 0 min gap, < 15 min buffer
    expect(labels(run({ blocks: [], appointments: appts, max: 100 }))).not.toContain("11:30 AM");
  });
  it("rejects a slot that ends inside the buffer before an appointment", () => {
    // 10:30–11:00 ends right at the 11:00 appointment
    expect(labels(run({ blocks: [], appointments: appts, max: 100 }))).not.toContain("10:30 AM");
  });
  it("accepts a slot exactly one buffer after an appointment ends (15-min grid)", () => {
    expect(labels(run({ blocks: [], appointments: appts, gridMin: 15, max: 100 }))).toContain(
      "11:45 AM",
    );
  });
  it("ignores cancelled appointments", () => {
    const cancelled: Appointment[] = appts.map((a) => ({ ...a, status: "cancelled" }));
    expect(labels(run({ blocks: [], appointments: cancelled, max: 100 }))).toContain("11:30 AM");
  });
});

describe("business hours", () => {
  it("is closed on Sunday", () => {
    const sunday = DateTime.fromISO("2026-11-29", { zone: CLINIC_TZ });
    expect(run({ day: sunday })).toMatchObject({ open: false, reason: "closed" });
  });
  it("rejects past days", () => {
    expect(run({ day: NOW.minus({ days: 1 }) })).toMatchObject({ open: false, reason: "past" });
  });
  it("allows a slot ending exactly at close, never past it", () => {
    const all = run({ appointments: [], blocks: [], max: 100 });
    expect(all.slots.at(-1)?.label).toBe("7:30 PM");
    const whitening = run({ appointments: [], blocks: [], durationMin: 45, max: 100 });
    expect(whitening.slots.at(-1)?.label).toBe("7:00 PM");
  });
  it("starts at opening time", () => {
    expect(run({ appointments: [], blocks: [] }).slots[0]?.label).toBe("10:00 AM");
  });
  it("respects minimum lead time today", () => {
    const today = run({ day: NOW.startOf("day"), appointments: [], blocks: [], max: 100 });
    // now 10:54 + 30 min lead → first slot 11:30
    expect(today.slots[0]?.label).toBe("11:30 AM");
  });
});

describe("options", () => {
  it("returns at most 3 slots", () => {
    expect(run({ appointments: [], blocks: [] }).slots).toHaveLength(3);
  });
  it("orders by closeness to preferred time", () => {
    expect(labels(run({ appointments: [], blocks: [], preferredTime: "15:10" }))).toEqual([
      "3:00 PM",
      "3:30 PM",
      "2:30 PM",
    ]);
  });
  it("treats a block as exact time (no buffer)", () => {
    const block: Block = {
      id: "b",
      startsAt: atClinicTime(TOMORROW, "12:00").toUTC().toISO()!,
      endsAt: atClinicTime(TOMORROW, "12:30").toUTC().toISO()!,
      label: "x",
    };
    expect(labels(run({ appointments: [], blocks: [block], max: 100 }))).toContain("12:30 PM");
  });
});

describe("seed and business data", () => {
  it("seeds the three brief appointments tomorrow in IST", () => {
    const times = seed.appointments.map((a) =>
      Interval.fromDateTimes(DateTime.fromISO(a.startsAt), DateTime.fromISO(a.endsAt))
        .mapEndpoints((d) => d.setZone(CLINIC_TZ))
        .toFormat("HH:mm"),
    );
    expect(times).toEqual(["11:00 – 11:30", "14:00 – 14:30", "18:30 – 19:00"]);
  });
  it("finds services by loose name", () => {
    expect(findService(SEED_SERVICES, "teeth cleaning")?.id).toBe("cleaning");
    expect(findService(SEED_SERVICES, "Cleaning")?.id).toBe("cleaning");
    expect(findService(SEED_SERVICES, "root canal consultation")?.durationMin).toBe(30);
    expect(findService(SEED_SERVICES, "braces")).toBeUndefined();
  });
  it("uses a 15-minute buffer", () => {
    expect(BUSINESS.bufferMin).toBe(15);
  });
});
