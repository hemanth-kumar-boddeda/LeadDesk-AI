import { describe, expect, it } from "vitest";
import { extractSlotChoice } from "@/lib/domain/intent";

const offered = [
  { startsAt: "2026-11-27T06:30:00Z", label: "12:00 PM" },
  { startsAt: "2026-11-27T11:00:00Z", label: "4:30 PM" },
];
const pick = (t: string) => extractSlotChoice(t, offered)?.label ?? null;

describe("slot choice extraction", () => {
  it("reads explicit times", () => {
    expect(pick("4:30 PM works.")).toBe("4:30 PM");
    expect(pick("4.30 pm please")).toBe("4:30 PM");
    expect(pick("430 is good")).toBe("4:30 PM");
    expect(pick("16:30")).toBe("4:30 PM");
    expect(pick("12 is fine")).toBe("12:00 PM");
    expect(pick("12 noon")).toBe("12:00 PM");
  });
  it("reads ordinals and relative picks", () => {
    expect(pick("the first one")).toBe("12:00 PM");
    expect(pick("second please")).toBe("4:30 PM");
    expect(pick("the later one")).toBe("4:30 PM");
  });
  it("returns null for times not offered, ambiguity, or no choice", () => {
    expect(pick("3 pm?")).toBeNull();
    expect(pick("Can I book a 4 PM slot tomorrow?")).toBeNull(); // 4 PM is not 4:30 PM
    expect(pick("12 or 4:30, either")).toBeNull();
    expect(pick("what's the price?")).toBeNull();
    expect(pick("Hemanth Kumar, 9876543210.")).toBeNull();
    expect(extractSlotChoice("4:30", [])).toBeNull();
  });
});
