import { describe, expect, it } from "vitest";
import { advance, canTransition } from "@/lib/domain/leads";
import { isValidName, normalizeIndianMobile, schemas } from "@/lib/server/tools";

describe("lead status transitions", () => {
  it("moves forward only", () => {
    expect(canTransition("new", "qualified")).toBe(true);
    expect(canTransition("qualified", "booked")).toBe(true);
    expect(canTransition("new", "booked")).toBe(true);
    expect(canTransition("booked", "qualified")).toBe(false);
    expect(canTransition("qualified", "new")).toBe(false);
    expect(canTransition("booked", "booked")).toBe(false);
  });
  it("lets any lead go to a human, and only resume takes it back", () => {
    expect(canTransition("booked", "needs_human")).toBe(true);
    expect(canTransition("needs_human", "booked")).toBe(false);
    expect(advance("needs_human", "qualified")).toBe("needs_human");
    expect(advance("booked", "qualified")).toBe("booked");
  });
});

describe("validation", () => {
  it("normalises Indian mobiles", () => {
    expect(normalizeIndianMobile("9876543210")).toBe("9876543210");
    expect(normalizeIndianMobile("+91 98765-43210")).toBe("9876543210");
    expect(normalizeIndianMobile("09876543210")).toBe("9876543210");
    expect(normalizeIndianMobile("5876543210")).toBeNull();
    expect(normalizeIndianMobile("98765")).toBeNull();
  });
  it("accepts real names only", () => {
    expect(isValidName("Hemanth Kumar")).toBe(true);
    expect(isValidName("D'Souza")).toBe(true);
    expect(isValidName("9")).toBe(false);
    expect(isValidName("")).toBe(false);
  });
  it("enforces tool schemas in Zod", () => {
    expect(
      schemas.check_availability.safeParse({
        service_name: "x",
        requested_date: "tomorrow",
        preferred_time: "16:30",
      }).success,
    ).toBe(true);
    expect(
      schemas.check_availability.safeParse({
        service_name: "x",
        requested_date: "tomorrow",
        preferred_time: "25:00",
      }).success,
    ).toBe(false);
    expect(
      schemas.escalate_to_human.safeParse({ lead_id: "LD-1", reason: "pain", urgency: "panic" })
        .success,
    ).toBe(false);
    expect(
      schemas.create_booking.safeParse({ service_name: "x", starts_at: "y", customer_name: "z" })
        .success,
    ).toBe(false);
  });
});
