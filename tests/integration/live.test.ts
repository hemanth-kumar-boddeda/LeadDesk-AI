import { describe, expect, it } from "vitest";
import { POST as toolRoute } from "@/app/api/live/tool/route";
import { readDb } from "@/lib/server/db";
import { createLiveSession, runLiveTool, saveLiveMessage } from "@/lib/server/live";
import { LIVE_CALL_RULES, PERSONA_PROMPT, PHONE_STYLE } from "@/lib/server/persona";
import { newLeadCtx, withTempDb } from "./helpers";

withTempDb();

describe("live call tools", () => {
  it("runs a tool like the text agent and returns the events to play on screen", async () => {
    const { leadId } = await newLeadCtx();
    const out = await runLiveTool(leadId, "check_availability", {
      service_name: "Teeth Cleaning",
      requested_date: "tomorrow",
    });
    expect((out.response.slots as { time: string }[]).map((s) => s.time)).toEqual([
      "12:00 PM",
      "4:30 PM",
    ]);
    const labels = out.events.flatMap((e) =>
      e.type === "trace" && e.step.status !== "running" ? [e.step.label] : [],
    );
    expect(labels).toEqual([
      "Incoming enquiry received",
      "Detected intent: Appointment booking",
      "Service identified: Teeth Cleaning",
      "Checking real-time availability…",
      "2 slots available",
    ]);
    expect(
      out.events.find((e) => e.type === "availability" && e.availability.state === "awaiting"),
    ).toBeTruthy();
    // the trace is saved on the lead, so a second tool call continues it instead of repeating the intro
    const second = await runLiveTool(leadId, "get_business_info", {});
    const secondLabels = second.events.flatMap((e) => (e.type === "trace" ? [e.step.label] : []));
    expect(secondLabels).not.toContain("Incoming enquiry received");
  });

  it("books through a live call: lead booked, owner notified, calendar event added", async () => {
    const { leadId } = await newLeadCtx();
    const out = await runLiveTool(leadId, "create_booking", {
      service_name: "Teeth Cleaning",
      starts_at: "2026-11-27T11:00:00Z",
      customer_name: "Hemanth Kumar",
      customer_phone: "9876543210",
    });
    expect(out.response).toMatchObject({ status: "confirmed", time: "4:30 PM" });
    expect(out.events.some((e) => e.type === "notice" && e.notice.title === "New booking")).toBe(
      true,
    );
    expect(out.events.some((e) => e.type === "calendar")).toBe(true);
    expect((await readDb()).leads.find((l) => l.id === leadId)).toMatchObject({
      status: "booked",
      name: "Hemanth Kumar",
    });
  });

  it("reports tool failures to the model as data instead of throwing", async () => {
    const { leadId } = await newLeadCtx();
    const out = await runLiveTool(leadId, "create_booking", {
      service_name: "Teeth Cleaning",
      starts_at: "2026-11-27T11:00:00Z",
      customer_name: "Hemanth Kumar",
      customer_phone: "123",
    });
    expect(out.response).toMatchObject({ error: "invalid_phone" });
  });

  it("rejects unknown calls and saves transcript lines to the lead", async () => {
    await expect(runLiveTool("LD-999", "get_business_info", {})).rejects.toMatchObject({
      status: 404,
    });
    const { leadId } = await newLeadCtx();
    const m = await saveLiveMessage(leadId, "customer", "  Hi there  ");
    expect(m).toMatchObject({ role: "customer", text: "Hi there" });
    expect((await readDb()).leads.find((l) => l.id === leadId)!.messages.at(-1)?.text).toBe(
      "Hi there",
    );
  });

  it("validates the tool route and refuses made-up tool names", async () => {
    const post = (body: unknown) =>
      toolRoute(
        new Request("http://x/api/live/tool", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        }),
      );
    expect((await post({ leadId: "LD-1", name: "drop_tables", args: {} })).status).toBe(400);
    expect((await post({ leadId: "nope", name: "get_business_info", args: {} })).status).toBe(400);
  });

  it("will not start a call without a Gemini key", async () => {
    const saved = [process.env.GEMINI_API_KEY, process.env.GOOGLE_API_KEY];
    delete process.env.GEMINI_API_KEY;
    delete process.env.GOOGLE_API_KEY;
    try {
      await expect(createLiveSession()).rejects.toMatchObject({ status: 503 });
    } finally {
      if (saved[0]) process.env.GEMINI_API_KEY = saved[0];
      if (saved[1]) process.env.GOOGLE_API_KEY = saved[1];
    }
  });
});

describe("persona", () => {
  const all = [PERSONA_PROMPT, PHONE_STYLE, LIVE_CALL_RULES].join("\n");
  it("is Priya, never an AI receptionist, and honest when sincerely asked", () => {
    expect(PERSONA_PROMPT).toContain("You are Priya");
    expect(PERSONA_PROMPT).toMatch(
      /Never call yourself an AI, a bot, an assistant or a receptionist/,
    );
    expect(PERSONA_PROMPT).toMatch(
      /sincerely asks whether you are a person, a bot or an AI, answer honestly/,
    );
    expect(PERSONA_PROMPT).toMatch(/Never claim to be human/);
    expect(LIVE_CALL_RULES).not.toMatch(/AI receptionist/i);
  });
  it("speaks casual Tenglish and Hinglish like Hyderabad, and avoids call-centre phrases", () => {
    expect(PERSONA_PROMPT).toMatch(/Tenglish/);
    expect(PERSONA_PROMPT).toMatch(/Hinglish/);
    expect(PERSONA_PROMPT).toMatch(/Never use call-centre phrases/);
  });
  it("closes the booking, redirects off-topic talk, and only persuades with the truth", () => {
    expect(all).toMatch(/ends with an appointment booked/);
    expect(all).toMatch(/Offer two concrete choices/);
    expect(all).toMatch(/Questions unrelated to the clinic/);
    expect(all).toMatch(/Persuade only with the truth/);
    expect(all).toMatch(/Never invent discounts, urgency, scarcity/);
  });
});
