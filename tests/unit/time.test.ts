import { DateTime } from "luxon";
import { afterEach, describe, expect, it } from "vitest";
import {
  atClinicTime,
  CLINIC_TZ,
  clinicNow,
  clinicTimeLabel,
  resolveClinicDate,
  toUtcIso,
} from "@/lib/domain/time";

const NOW = DateTime.fromISO("2026-11-26T23:30:00", { zone: CLINIC_TZ });

describe("time", () => {
  afterEach(() => {
    delete process.env.DEMO_NOW;
  });

  it("resolves today / tomorrow / ISO dates in clinic time", () => {
    expect(resolveClinicDate("tomorrow", NOW)?.toISODate()).toBe("2026-11-27");
    expect(resolveClinicDate("Today", NOW)?.toISODate()).toBe("2026-11-26");
    expect(resolveClinicDate("2026-12-01", NOW)?.toISODate()).toBe("2026-12-01");
    expect(resolveClinicDate("next week", NOW)).toBeNull();
    expect(resolveClinicDate("2026-13-01", NOW)).toBeNull();
  });

  it("uses the IST day even when UTC is on the previous day", () => {
    // 23:30 IST = 18:00Z same day; 05:00 IST on the 27th = 23:30Z on the 26th
    const early = DateTime.fromISO("2026-11-27T05:00:00", { zone: CLINIC_TZ });
    expect(early.toUTC().toISODate()).toBe("2026-11-26");
    expect(resolveClinicDate("today", early)?.toISODate()).toBe("2026-11-27");
  });

  it("converts clinic wall time to UTC and back", () => {
    const day = DateTime.fromISO("2026-11-27", { zone: CLINIC_TZ });
    const iso = toUtcIso(atClinicTime(day, "16:30"));
    expect(iso).toBe("2026-11-27T11:00:00Z");
    expect(clinicTimeLabel(iso)).toBe("4:30 PM");
  });

  it("honours DEMO_NOW and rejects bad values", () => {
    process.env.DEMO_NOW = "2026-11-26T10:00:00+05:30";
    expect(clinicNow().toFormat("yyyy-MM-dd HH:mm")).toBe("2026-11-26 10:00");
    process.env.DEMO_NOW = "nope";
    expect(() => clinicNow()).toThrow(/DEMO_NOW/);
  });
});
