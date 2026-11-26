import { describe, expect, it } from "vitest";
import { readDb } from "@/lib/server/db";
import { runTool, toolDefinitions } from "@/lib/server/tools";
import { getLead, newLeadCtx, NOW, withTempDb } from "./helpers";

withTempDb();

const SLOT_1630 = "2026-11-27T11:00:00Z";
const SLOT_1200 = "2026-11-27T06:30:00Z";
const book = (over: Record<string, unknown> = {}) => ({
  service_name: "Teeth Cleaning",
  starts_at: SLOT_1630,
  customer_name: "Hemanth Kumar",
  customer_phone: "9876543210",
  ...over,
});

describe("tool definitions", () => {
  it("exposes the six tools as strict, closed schemas without unsupported keywords", () => {
    const defs = toolDefinitions();
    expect(defs.map((d) => d.name)).toEqual([
      "get_business_info",
      "check_availability",
      "create_booking",
      "notify_owner",
      "record_customer_sentiment",
      "escalate_to_human",
    ]);
    for (const d of defs) {
      expect(d.strict).toBe(true);
      expect(d.input_schema).toMatchObject({ type: "object", additionalProperties: false });
      expect(JSON.stringify(d.input_schema)).not.toMatch(
        /"(minLength|maxLength|pattern|\$schema)"/,
      );
    }
  });
});

describe("get_business_info", () => {
  it("returns services, hours and policies", async () => {
    const r = await runTool("get_business_info", {}, await newLeadCtx());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data.services).toContainEqual({
      name: "Teeth Cleaning",
      duration_min: 30,
      price_inr: 999,
    });
    expect(r.data.working_hours).toMatch(/Closed on Sunday/);
    expect(r.data.cancellation_policy).toBeTruthy();
  });
});

describe("check_availability", () => {
  it("returns the two real slots tomorrow and qualifies the lead", async () => {
    const ctx = await newLeadCtx();
    const r = await runTool(
      "check_availability",
      { service_name: "teeth cleaning", requested_date: "tomorrow" },
      ctx,
    );
    expect(r).toMatchObject({
      ok: true,
      data: {
        service: "Teeth Cleaning",
        date: "2026-11-27",
        duration_min: 30,
        open: true,
        total_open: 2,
        slots: [
          { starts_at: SLOT_1200, time: "12:00 PM" },
          { starts_at: SLOT_1630, time: "4:30 PM" },
        ],
      },
    });
    expect(await getLead(ctx.leadId)).toMatchObject({
      status: "qualified",
      serviceId: "cleaning",
      intent: "Book appointment",
    });
  });

  it("reports Sunday as closed with no slots", async () => {
    const r = await runTool(
      "check_availability",
      { service_name: "Dental Consultation", requested_date: "2026-11-29" },
      await newLeadCtx(),
    );
    expect(r).toMatchObject({ ok: true, data: { open: false, slots: [] } });
  });

  it("rejects unknown services, bad dates and bad inputs", async () => {
    const ctx = await newLeadCtx();
    expect(
      await runTool(
        "check_availability",
        { service_name: "braces", requested_date: "tomorrow" },
        ctx,
      ),
    ).toMatchObject({ ok: false, error: "unknown_service" });
    expect(
      await runTool(
        "check_availability",
        { service_name: "cleaning", requested_date: "next week" },
        ctx,
      ),
    ).toMatchObject({ ok: false, error: "invalid_date" });
    expect(
      await runTool(
        "check_availability",
        { service_name: "cleaning", requested_date: "tomorrow", preferred_time: "4pm" },
        ctx,
      ),
    ).toMatchObject({ ok: false, error: "invalid_input" });
    expect(
      await runTool(
        "check_availability",
        { service_name: "cleaning", requested_date: "tomorrow", extra: 1 },
        ctx,
      ),
    ).toMatchObject({ ok: false, error: "invalid_input" });
  });
});

describe("create_booking", () => {
  it("books, updates the lead, notifies the owner, audits, and removes the slot", async () => {
    const ctx = await newLeadCtx();
    const r = await runTool("create_booking", book({ customer_phone: "+91 98765 43210" }), ctx);
    expect(r).toMatchObject({
      ok: true,
      data: { status: "confirmed", time: "4:30 PM", customer_phone: "9876543210" },
    });

    const db = await readDb();
    const appt = db.appointments.find((a) => a.source === "leaddesk");
    expect(appt).toMatchObject({
      startsAt: SLOT_1630,
      endsAt: "2026-11-27T11:30:00Z",
      customerName: "Hemanth Kumar",
      leadId: ctx.leadId,
    });
    expect(await getLead(ctx.leadId)).toMatchObject({
      status: "booked",
      name: "Hemanth Kumar",
      phone: "9876543210",
      appointmentId: appt!.id,
    });
    expect(db.notifications).toHaveLength(1);
    expect(db.notifications[0]).toMatchObject({
      eventType: "booking_created",
      tone: "success",
      message: "Teeth Cleaning — Hemanth Kumar · Tomorrow 4:30 PM",
    });
    expect(db.audit.map((a) => a.action)).toContain("booking.created");

    const after = await runTool(
      "check_availability",
      { service_name: "Teeth Cleaning", requested_date: "tomorrow" },
      ctx,
    );
    expect(after.ok && after.data.slots).toEqual([{ starts_at: SLOT_1200, time: "12:00 PM" }]);
  });

  it("is idempotent for the same lead, service and slot", async () => {
    const ctx = await newLeadCtx();
    const a = await runTool("create_booking", book(), ctx);
    const b = await runTool("create_booking", book(), ctx);
    expect(b).toMatchObject({ ok: true, data: { idempotent_replay: true } });
    expect(a.ok && b.ok && a.data.appointment_id).toBe(b.ok && b.data.appointment_id);
    const db = await readDb();
    expect(db.appointments.filter((x) => x.source === "leaddesk")).toHaveLength(1);
    expect(db.notifications).toHaveLength(1);
  });

  it("refuses a slot that conflicts with blocked time, buffer, off-grid or another booking", async () => {
    const ctx = await newLeadCtx();
    // 12:30 IST = lunch; 11:30 IST = inside buffer after 11:00 appt; 16:45 IST = off the 30-min grid
    for (const starts_at of [
      "2026-11-27T07:00:00Z",
      "2026-11-27T06:00:00Z",
      "2026-11-27T11:15:00Z",
    ]) {
      expect(await runTool("create_booking", book({ starts_at }), ctx)).toMatchObject({
        ok: false,
        error: "slot_unavailable",
      });
    }
    await runTool("create_booking", book(), ctx);
    const other = await newLeadCtx();
    const clash = await runTool(
      "create_booking",
      book({ customer_name: "Ravi Teja", customer_phone: "9000000001" }),
      other,
    );
    expect(clash).toMatchObject({
      ok: false,
      error: "slot_unavailable",
      data: { alternatives: [{ time: "12:00 PM" }] },
    });
  });

  it("allows only one of two concurrent bookings for the same slot", async () => {
    const [a, b] = await Promise.all([newLeadCtx(), newLeadCtx()]);
    const results = await Promise.all([
      runTool("create_booking", book(), a),
      runTool(
        "create_booking",
        book({ customer_name: "Ravi Teja", customer_phone: "9000000001" }),
        b,
      ),
    ]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect((await readDb()).appointments.filter((x) => x.startsAt === SLOT_1630)).toHaveLength(1);
  });

  it("validates phone, name and time", async () => {
    const ctx = await newLeadCtx();
    expect(await runTool("create_booking", book({ customer_phone: "12345" }), ctx)).toMatchObject({
      error: "invalid_phone",
    });
    expect(await runTool("create_booking", book({ customer_name: "9" }), ctx)).toMatchObject({
      error: "invalid_name",
    });
    expect(await runTool("create_booking", book({ starts_at: "half four" }), ctx)).toMatchObject({
      error: "invalid_time",
    });
    expect((await readDb()).appointments.filter((x) => x.source === "leaddesk")).toHaveLength(0);
  });
});

describe("notify_owner", () => {
  it("adds a notification for the current lead and dedupes repeats", async () => {
    const ctx = await newLeadCtx();
    const input = {
      lead_id: ctx.leadId,
      event_type: "callback_request",
      message: "Wants a call about braces",
    };
    expect(await runTool("notify_owner", input, ctx)).toMatchObject({
      ok: true,
      data: { deduplicated: false },
    });
    expect(await runTool("notify_owner", input, ctx)).toMatchObject({
      ok: true,
      data: { deduplicated: true },
    });
    expect((await readDb()).notifications).toHaveLength(1);
  });

  it("collapses notify_owner after create_booking into the booking notification", async () => {
    const ctx = await newLeadCtx();
    await runTool("create_booking", book(), ctx);
    const r = await runTool(
      "notify_owner",
      { lead_id: ctx.leadId, event_type: "booking_created", message: "Booked" },
      ctx,
    );
    expect(r).toMatchObject({ ok: true, data: { deduplicated: true } });
    expect((await readDb()).notifications).toHaveLength(1);
  });

  it("refuses another lead's id", async () => {
    const ctx = await newLeadCtx();
    expect(
      await runTool("notify_owner", { lead_id: "LD-1", event_type: "other", message: "x" }, ctx),
    ).toMatchObject({ error: "lead_mismatch" });
  });
});

describe("escalate_to_human", () => {
  it("marks Needs Human, pauses AI, adds a system message and a danger alert", async () => {
    const ctx = await newLeadCtx();
    const r = await runTool(
      "escalate_to_human",
      { lead_id: ctx.leadId, reason: "Severe tooth pain and swelling", urgency: "emergency" },
      ctx,
    );
    expect(r).toMatchObject({ ok: true, data: { escalated: true, ai_paused: true } });
    const lead = await getLead(ctx.leadId);
    expect(lead).toMatchObject({
      status: "needs_human",
      aiPaused: true,
      urgency: "High",
      statusBeforeHuman: "new",
    });
    expect(lead.messages.at(-1)).toMatchObject({
      role: "system",
      text: "Conversation handed to the SmileCare team",
    });
    const db = await readDb();
    expect(db.notifications[0]).toMatchObject({
      eventType: "escalation",
      tone: "danger",
      title: "Urgent: patient needs a human",
    });
    expect(db.audit.map((a) => a.action)).toContain("lead.escalated");
  });
});

describe("runTool", () => {
  it("rejects unknown tools without throwing", async () => {
    expect(await runTool("drop_tables", {}, { leadId: "x", now: NOW })).toMatchObject({
      ok: false,
      error: "unknown_tool",
    });
  });
});
