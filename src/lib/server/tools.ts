import "server-only";
import type Anthropic from "@anthropic-ai/sdk";
import { DateTime } from "luxon";
import { z } from "zod";
import { computeAvailability } from "@/lib/domain/availability";
import { BUSINESS, findService } from "@/lib/domain/business";
import { advance, CONCERNS } from "@/lib/domain/leads";
import {
  CLINIC_TZ,
  clinicTimeLabel,
  dayLabel,
  resolveClinicDate,
  toUtcIso,
} from "@/lib/domain/time";
import type { Appointment, Block } from "@/lib/domain/types";
import { availabilityInputs, syncToGoogle } from "./calendar";
import { audit, newId, withDb, type Db, type Lead } from "./db";
import { CalendarError } from "./google";
import { escalate, notifyOwner } from "./owner";

export interface ToolContext {
  leadId: string;
  now: DateTime;
}

export type ToolResult =
  | { ok: true; data: Record<string, unknown> }
  | { ok: false; error: string; message: string; data?: Record<string, unknown> };

const fail = (error: string, message: string, data?: Record<string, unknown>): ToolResult => ({
  ok: false,
  error,
  message,
  data,
});

// ---------- validation helpers (also unit-tested) ----------

/** Normalises Indian mobile numbers: "+91 98765 43210" → "9876543210". Null if invalid. */
export function normalizeIndianMobile(raw: string): string | null {
  let d = raw.replace(/\D/g, "");
  if (d.length === 12 && d.startsWith("91")) d = d.slice(2);
  if (d.length === 11 && d.startsWith("0")) d = d.slice(1);
  return /^[6-9]\d{9}$/.test(d) ? d : null;
}

// \p{M}: Telugu, Hindi and other Indic names use combining vowel signs.
export const isValidName = (n: string) => /^\p{L}[\p{L}\p{M} .'-]{1,59}$/u.test(n.trim());

// ---------- input schemas ----------

export const schemas = {
  get_business_info: z.strictObject({}),
  check_availability: z.strictObject({
    service_name: z
      .string()
      .min(1)
      .max(80)
      .describe('Service the customer wants, e.g. "Teeth Cleaning".'),
    requested_date: z
      .string()
      .min(1)
      .max(20)
      .describe('Clinic-local date as YYYY-MM-DD, or the words "today" / "tomorrow".'),
    preferred_time: z
      .string()
      .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
      .optional()
      .describe(
        "Optional 24-hour HH:mm clinic time the customer prefers; results are ordered by closeness.",
      ),
  }),
  create_booking: z.strictObject({
    service_name: z.string().min(1).max(80).describe("Service being booked."),
    starts_at: z
      .string()
      .min(1)
      .max(40)
      .describe("Exact starts_at value of a slot returned by check_availability (ISO 8601, UTC)."),
    customer_name: z.string().min(1).max(60).describe("Customer's full name as they gave it."),
    customer_phone: z.string().min(1).max(20).describe("Customer's 10-digit Indian mobile number."),
    notes: z.string().max(300).optional().describe("Optional short note for the clinic."),
  }),
  notify_owner: z.strictObject({
    lead_id: z
      .string()
      .min(1)
      .max(20)
      .describe("The current lead id from the conversation context."),
    event_type: z
      .enum([
        "booking_created",
        "booking_changed",
        "question",
        "complaint",
        "callback_request",
        "other",
      ])
      .describe("What the owner is being told about."),
    message: z.string().min(1).max(300).describe("One-line summary for the clinic owner."),
  }),
  record_customer_sentiment: z.strictObject({
    mood: z
      .enum(["negative", "hesitant", "neutral", "positive"])
      .describe("How the customer feels right now."),
    concerns: z
      .array(z.enum(CONCERNS))
      .max(5)
      .describe(
        "Worries the customer has raised so far: price, anxiety (fear of pain or dentists), time, trust, other. Empty if none.",
      ),
  }),
  escalate_to_human: z.strictObject({
    lead_id: z
      .string()
      .min(1)
      .max(20)
      .describe("The current lead id from the conversation context."),
    reason: z.string().min(1).max(300).describe("Why a human must take over, in one sentence."),
    urgency: z
      .enum(["low", "normal", "high", "emergency"])
      .describe("emergency = pain, swelling, bleeding, trauma."),
  }),
} as const;

export type ToolName = keyof typeof schemas;

const DESCRIPTIONS: Record<ToolName, string> = {
  get_business_info:
    "Returns SmileCare Dental's profile: name, location, active services with prices and durations, working hours, booking buffer, FAQs and cancellation policy. Call it whenever the customer asks about services, prices, timings, location or policies, or when you need to map what they said to an exact service name. Takes no input.",
  check_availability:
    "Reads the clinic calendar and returns genuinely free start times for one service on one day. It applies business hours (closed Sunday), the service duration, the 15-minute buffer around appointments, blocked staff time and minimum notice. Returns at most 3 slots, each with starts_at (UTC ISO) and a human time label, plus total_open. You MUST call this before mentioning any time to the customer, and offer only the slots it returns. If open is false or slots is empty, say so and suggest another day.",
  create_booking:
    "Books an appointment. Only call after the customer has chosen a slot AND given their name and mobile number, and you have every detail (service, date, time, name, phone). starts_at must be copied exactly from a check_availability result. The server re-checks the slot, prevents double-booking, creates the calendar event, marks the lead Booked and notifies the owner. If it returns slot_unavailable, offer the alternatives it includes. If it returns invalid_phone or invalid_name, ask the customer to correct that one detail.",
  notify_owner:
    "Adds a notification to the clinic owner's dashboard. Bookings already notify the owner automatically, so use this for other events the team should know about: a question you could not answer, a complaint, a callback request, or a change to an existing booking. Does not send email or SMS.",
  record_customer_sentiment:
    "Records a worried or unhappy customer's mood and concerns for the clinic's lead record. Call it when the customer raises a worry (a price feels high, they are scared of pain, short of time, or doubt the clinic) or sounds negative, and again when that customer warms up and becomes positive. Do not call it for ordinary friendly bookings. Call it alongside your other tools; never mention it to the customer.",
  escalate_to_human:
    "Hands the conversation to the clinic team and stops automatic AI replies. Call immediately for severe pain, swelling, bleeding, trauma or any medical emergency (urgency emergency or high), when the customer asks for a person, is upset, or needs medical advice you must not give. After calling it, tell the customer a team member will contact them shortly; for emergencies also give the clinic phone number.",
};

/** JSON Schema keywords strict tool mode may reject. Zod still enforces them server-side. */
const SERVER_ONLY_KEYWORDS = new Set(["$schema", "minLength", "maxLength", "pattern", "format"]);

function stripServerOnly(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(stripServerOnly);
  if (node && typeof node === "object") {
    return Object.fromEntries(
      Object.entries(node)
        .filter(([k]) => !SERVER_ONLY_KEYWORDS.has(k))
        .map(([k, v]) => [
          k,
          k === "properties"
            ? Object.fromEntries(
                Object.entries(v as object).map(([pk, pv]) => [pk, stripServerOnly(pv)]),
              )
            : stripServerOnly(v),
        ]),
    );
  }
  return node;
}

export function toolDefinitions(): Anthropic.Tool[] {
  return (Object.keys(schemas) as ToolName[]).map((name) => {
    const input_schema = stripServerOnly(z.toJSONSchema(schemas[name])) as Record<string, unknown>;
    return {
      name,
      description: DESCRIPTIONS[name],
      input_schema: input_schema as Anthropic.Tool["input_schema"],
      strict: true,
    };
  });
}

// ---------- handlers ----------

function leadOf(db: Db, ctx: ToolContext): Lead {
  const lead = db.leads.find((l) => l.id === ctx.leadId);
  if (!lead) throw new Error(`lead ${ctx.leadId} missing`);
  return lead;
}

function activeServices(db: Db) {
  return db.services.filter((s) => s.active);
}

function openSlots(
  inputs: { appointments: Appointment[]; blocks: Block[] },
  ctx: ToolContext,
  day: DateTime,
  durationMin: number,
  preferredTime?: string,
  max = 3,
) {
  return computeAvailability({
    day,
    durationMin,
    appointments: inputs.appointments,
    blocks: inputs.blocks,
    now: ctx.now,
    preferredTime,
    max,
    bufferMin: BUSINESS.bufferMin,
  });
}

/** Calendar inputs for a day, or a tool failure when Google can't be read (never guess slots). */
async function inputsOrFail(db: Db, ctx: ToolContext, day: DateTime) {
  try {
    return { ok: true as const, inputs: await availabilityInputs(db, day) };
  } catch (e) {
    if (!(e instanceof CalendarError)) throw e;
    notifyOwner(db, ctx.now, {
      leadId: ctx.leadId,
      eventType: "calendar_unavailable",
      title: "Google Calendar unavailable",
      message: `${e.message} The AI could not check availability.`,
      tone: "danger",
    });
    return {
      ok: false as const,
      result: fail(
        "calendar_unavailable",
        "The live calendar can't be read right now. Apologise, don't offer any time, and say the team will confirm a slot shortly.",
      ),
    };
  }
}

type Handler<N extends ToolName> = (
  db: Db,
  input: z.infer<(typeof schemas)[N]>,
  ctx: ToolContext,
) => ToolResult | Promise<ToolResult>;

const handlers: { [N in ToolName]: Handler<N> } = {
  get_business_info: (db) => ({
    ok: true,
    data: {
      name: BUSINESS.name,
      location: BUSINESS.location,
      phone: BUSINESS.phone,
      timezone: BUSINESS.timezone,
      services: activeServices(db).map((s) => ({
        name: s.name,
        duration_min: s.durationMin,
        price_inr: s.priceInr,
      })),
      working_hours: "Monday to Saturday, 10:00 AM to 8:00 PM. Closed on Sunday.",
      booking_buffer_min: BUSINESS.bufferMin,
      faqs: BUSINESS.faqs,
      cancellation_policy: BUSINESS.cancellationPolicy,
    },
  }),

  check_availability: async (db, input, ctx) => {
    const service = findService(activeServices(db), input.service_name);
    if (!service)
      return fail("unknown_service", `No active service matches "${input.service_name}".`, {
        services: activeServices(db).map((s) => s.name),
      });
    const day = resolveClinicDate(input.requested_date, ctx.now);
    if (!day) return fail("invalid_date", "requested_date must be YYYY-MM-DD, today or tomorrow.");

    const cal = await inputsOrFail(db, ctx, day);
    if (!cal.ok) return cal.result;
    const result = openSlots(cal.inputs, ctx, day, service.durationMin, input.preferred_time);
    const lead = leadOf(db, ctx);
    lead.serviceId = service.id;
    lead.intent = "Book appointment";
    lead.urgency ??= "Normal";
    lead.status = advance(lead.status, "qualified");
    lead.updatedAt = toUtcIso(ctx.now);
    audit(db, ctx.now, "availability.checked", {
      leadId: lead.id,
      detail: `${service.id} ${day.toISODate()} → ${result.slots.length}`,
    });

    return {
      ok: true,
      data: {
        service: service.name,
        date: day.toISODate(),
        date_label: dayLabel(day, ctx.now),
        duration_min: service.durationMin,
        price_inr: service.priceInr,
        open: result.open,
        ...(result.open
          ? {}
          : {
              reason:
                result.reason === "closed"
                  ? "Clinic is closed that day."
                  : "That date is in the past.",
            }),
        slots: result.slots.map((s) => ({ starts_at: s.startsAt, time: s.label })),
        total_open: result.totalOpen,
      },
    };
  },

  create_booking: async (db, input, ctx) => {
    const lead = leadOf(db, ctx);
    const service = findService(activeServices(db), input.service_name);
    if (!service)
      return fail("unknown_service", `No active service matches "${input.service_name}".`);
    const phone = normalizeIndianMobile(input.customer_phone);
    if (!phone)
      return fail(
        "invalid_phone",
        "Phone must be a 10-digit Indian mobile number starting with 6-9.",
      );
    if (!isValidName(input.customer_name))
      return fail("invalid_name", "Please provide the customer's name.");
    const start = DateTime.fromISO(input.starts_at, { setZone: true });
    if (!start.isValid)
      return fail("invalid_time", "starts_at must be an ISO timestamp from check_availability.");

    const idemKey = `${lead.id}:${service.id}:${start.toUTC().toMillis()}`;
    const existingId = db.idempotency[idemKey];
    const existing =
      existingId && db.appointments.find((a) => a.id === existingId && a.status === "confirmed");
    if (existing)
      return {
        ok: true,
        data: { ...confirmation(existing, service.name, ctx), idempotent_replay: true },
      };

    // Re-check against the live calendar inside the write lock: hours, grid, buffer, blocks, lead time.
    const day = start.setZone(CLINIC_TZ).startOf("day");
    const cal = await inputsOrFail(db, ctx, day);
    if (!cal.ok) return cal.result;
    const all = openSlots(
      cal.inputs,
      ctx,
      day,
      service.durationMin,
      undefined,
      Number.POSITIVE_INFINITY,
    );
    const slot = all.slots.find(
      (s) => DateTime.fromISO(s.startsAt).toMillis() === start.toMillis(),
    );
    if (!slot) {
      audit(db, ctx.now, "booking.rejected", {
        leadId: lead.id,
        detail: `slot_unavailable ${input.starts_at}`,
      });
      return fail("slot_unavailable", "That time is no longer available.", {
        alternatives: openSlots(cal.inputs, ctx, day, service.durationMin).slots.map((s) => ({
          starts_at: s.startsAt,
          time: s.label,
        })),
      });
    }

    const appointment: Appointment = {
      id: newId(),
      serviceId: service.id,
      startsAt: slot.startsAt,
      endsAt: slot.endsAt,
      customerName: input.customer_name.trim(),
      customerPhone: phone,
      status: "confirmed",
      source: "leaddesk",
      leadId: lead.id,
      notes: input.notes,
    };
    db.appointments.push(appointment);
    db.idempotency[idemKey] = appointment.id;
    await syncToGoogle(db, ctx.now, appointment, "created");

    Object.assign(lead, {
      name: appointment.customerName,
      phone,
      serviceId: service.id,
      intent: "Book appointment",
      appointmentId: appointment.id,
      status: advance(advance(lead.status, "qualified"), "booked"),
      updatedAt: toUtcIso(ctx.now),
    });
    audit(db, ctx.now, "booking.created", {
      leadId: lead.id,
      appointmentId: appointment.id,
      detail: `${service.id} ${slot.startsAt}${input.notes ? ` · ${input.notes}` : ""}`,
    });

    const when = `${dayLabel(day, ctx.now).split(" · ")[0]} ${slot.label}`;
    notifyOwner(db, ctx.now, {
      leadId: lead.id,
      eventType: "booking_created",
      title: "New booking",
      message: `${service.name} — ${appointment.customerName} · ${when}`,
      tone: "success",
    });
    return { ok: true, data: confirmation(appointment, service.name, ctx) };
  },

  notify_owner: (db, input, ctx) => {
    if (input.lead_id !== ctx.leadId)
      return fail("lead_mismatch", "lead_id must be the current conversation's lead.");
    const lead = leadOf(db, ctx);
    const { notification, deduplicated } = notifyOwner(db, ctx.now, {
      leadId: lead.id,
      eventType: input.event_type,
      title: input.event_type === "booking_created" ? "New booking" : "Message for the team",
      message: input.message,
      tone:
        input.event_type === "complaint"
          ? "danger"
          : input.event_type === "booking_created"
            ? "success"
            : "info",
    });
    return { ok: true, data: { notified: true, notification_id: notification.id, deduplicated } };
  },

  record_customer_sentiment: (db, input, ctx) => {
    const lead = leadOf(db, ctx);
    const before = lead.mood;
    lead.moodStart ??= input.mood;
    lead.mood = input.mood;
    lead.concerns = [...new Set([...(lead.concerns ?? []), ...input.concerns])];
    lead.updatedAt = toUtcIso(ctx.now);
    audit(db, ctx.now, "lead.sentiment", {
      leadId: lead.id,
      detail: `${before ?? "-"} → ${input.mood} [${lead.concerns.join(",")}]`,
    });
    return { ok: true, data: { recorded: true, mood: lead.mood, concerns: lead.concerns } };
  },

  escalate_to_human: (db, input, ctx) => {
    if (input.lead_id !== ctx.leadId)
      return fail("lead_mismatch", "lead_id must be the current conversation's lead.");
    const lead = leadOf(db, ctx);
    if (input.urgency === "emergency" || input.urgency === "high") lead.urgency = "High";
    escalate(db, ctx.now, lead, input.reason, input.urgency);
    return { ok: true, data: { escalated: true, ai_paused: true, clinic_phone: BUSINESS.phone } };
  },
};

function confirmation(a: Appointment, serviceName: string, ctx: ToolContext) {
  const day = DateTime.fromISO(a.startsAt).setZone(CLINIC_TZ);
  return {
    appointment_id: a.id,
    service: serviceName,
    starts_at: a.startsAt,
    ends_at: a.endsAt,
    date_label: dayLabel(day, ctx.now),
    time: clinicTimeLabel(a.startsAt),
    customer_name: a.customerName,
    customer_phone: a.customerPhone,
    status: "confirmed",
    calendar: a.googleEventId ? "google" : "leaddesk",
  };
}

/** Validates input, runs the tool under the write lock, and never throws. */
export async function runTool(name: string, input: unknown, ctx: ToolContext): Promise<ToolResult> {
  if (!(name in schemas)) return fail("unknown_tool", `Unknown tool ${name}.`);
  const tool = name as ToolName;
  const parsed = schemas[tool].safeParse(input ?? {});
  if (!parsed.success) {
    return fail(
      "invalid_input",
      parsed.error.issues.map((i) => `${i.path.join(".") || "input"}: ${i.message}`).join("; "),
    );
  }
  try {
    return await withDb((db) =>
      (handlers[tool] as Handler<typeof tool>)(db, parsed.data as never, ctx),
    );
  } catch (e) {
    console.error(`[tool:${tool}]`, e);
    return fail(
      "internal_error",
      "The tool failed. Apologise briefly and offer to have the team call back.",
    );
  }
}
