import { describe, expect, it } from "vitest";
import { speakable } from "@/lib/demo/speakable";

describe("speakable", () => {
  it("reads rupees and phone numbers the way a person would", () => {
    expect(speakable("Cleaning is ₹999 for 30 minutes.")).toBe(
      "Cleaning is 999 rupees for 30 minutes.",
    );
    expect(speakable("Whitening is ₹4,999.")).toBe("Whitening is 4999 rupees.");
    expect(speakable("Hemanth Kumar, 9876543210.")).toBe("Hemanth Kumar, 9 8 7 6 5 4 3 2 1 0.");
  });
  it("keeps times and short numbers, drops markdown and dashes", () => {
    expect(speakable("Tomorrow at 4:30 PM — see you!")).toBe("Tomorrow at 4:30 PM, see you!");
    expect(speakable("**Booked.** Lead `LD-2041`")).toBe("Booked. Lead LD-2041");
  });
});
