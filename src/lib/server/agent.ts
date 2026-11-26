import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { ApiError as GeminiApiError } from "@google/genai";
import type {
  BetaContentBlock,
  BetaMessage,
  MessageCreateParamsNonStreaming as BetaMessageCreateParamsNonStreaming,
  BetaMessageParam,
  BetaToolResultBlockParam,
  BetaToolUseBlock,
} from "@anthropic-ai/sdk/resources/beta/messages/messages";
import { DateTime } from "luxon";
import type {
  AvailabilityView,
  Channel,
  ChatMessage,
  Notice,
  TraceStep,
  TraceStatus,
} from "@/lib/demo/types";
import { findService } from "@/lib/domain/business";
import { extractSlotChoice } from "@/lib/domain/intent";
import { CONCERN_LABEL, MOOD_LABEL, type Concern, type Mood } from "@/lib/domain/leads";
import { CLINIC_TZ, clinicNow, toUtcIso } from "@/lib/domain/time";
import { createLead, newId, readDb, withDb, type Db, type Lead } from "./db";
import { defaultGeminiClient } from "./gemini";
import { mockClient } from "./mock-llm";
import { PERSONA_PROMPT, PHONE_STYLE } from "./persona";
import { calendarSnapshot, leadView, noticeView } from "./snapshot";
import { runTool, toolDefinitions, type ToolName, type ToolResult } from "./tools";

export const MODEL = "claude-opus-5-5";
const MAX_ITERATIONS = 6;
const CUSTOMER_FALLBACK = "Thanks for your message. Our team will get back to you shortly.";

export type AgentEvent =
  | { type: "lead"; leadId: string; lead: ReturnType<typeof leadView> }
  | { type: "message"; message: ChatMessage }
  | { type: "typing"; on: boolean }
  | { type: "trace"; step: TraceStep }
  | { type: "availability"; availability: AvailabilityView }
  | { type: "calendar"; calendar: Awaited<ReturnType<typeof calendarSnapshot>> }
  | { type: "notice"; notice: Notice }
  | { type: "owner_error"; message: string }
  | { type: "done" };

/** The one SDK call the agent needs; injectable so tests can script Claude's replies. */
export interface AgentClient {
  create(params: BetaMessageCreateParamsNonStreaming): Promise<BetaMessage>;
}

export type Provider = "gemini" | "anthropic" | "mock";

/**
 * LLM_PROVIDER picks explicitly; otherwise whichever key is present wins, Gemini first
 * (free tier). Returns null when no key is configured.
 */
export function activeProvider(
  env: Record<string, string | undefined> = process.env,
): Provider | null {
  const gemini = env.GEMINI_API_KEY || env.GOOGLE_API_KEY;
  const anthropic = env.ANTHROPIC_API_KEY || env.ANTHROPIC_AUTH_TOKEN;
  if (env.LLM_PROVIDER === "mock") return "mock";
  if (env.LLM_PROVIDER === "gemini") return gemini ? "gemini" : null;
  if (env.LLM_PROVIDER === "anthropic") return anthropic ? "anthropic" : null;
  return gemini ? "gemini" : anthropic ? "anthropic" : null;
}

export function defaultClient(): AgentClient | null {
  const provider = activeProvider();
  if (provider === "mock") return mockClient();
  if (provider === "gemini")
    return defaultGeminiClient((process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY)!);
  if (provider === "anthropic") {
    const anthropic = new Anthropic();
    return { create: (p) => anthropic.beta.messages.create(p) };
  }
  return null;
}

// ---------------- prompt ----------------

function contextBlock(lead: Lead, now: DateTime): string {
  const today = now.setZone(CLINIC_TZ);
  const ctx = `Conversation context: today is ${today.toFormat("cccc, d LLLL yyyy")} and tomorrow is ${today.plus({ days: 1 }).toFormat("cccc, d LLLL yyyy")} (clinic time, ${CLINIC_TZ}). The current lead id is ${lead.id}.`;
  if (lead.channel === "phone") {
    return `${ctx} ${PHONE_STYLE} You have already greeted them, so do not introduce yourself again.`;
  }
  const channel =
    lead.channel === "whatsapp"
      ? "WhatsApp"
      : lead.channel === "instagram"
        ? "Instagram"
        : "website chat";
  return `${ctx} The patient is writing on ${channel}.`;
}

function requestParams(
  lead: Lead,
  now: DateTime,
  messages: BetaMessageParam[],
): BetaMessageCreateParamsNonStreaming {
  return {
    model: MODEL,
    max_tokens: 4096,
    system: [
      { type: "text", text: PERSONA_PROMPT },
      { type: "text", text: contextBlock(lead, now) },
    ],
    tools: toolDefinitions(),
    tool_choice: { type: "auto" },
    output_config: { effort: "low" },
    cache_control: { type: "ephemeral" },
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    messages,
  };
}

/** The intent the model's first action reveals, shown in the trace once it is known. */
export function intentLabel(toolNames: string[]): string {
  if (toolNames.includes("create_booking") || toolNames.includes("check_availability"))
    return "Detected intent: Appointment booking";
  if (toolNames.includes("escalate_to_human")) return "Detected intent: Urgent, needs a human";
  if (toolNames.includes("get_business_info")) return "Detected intent: Clinic info or pricing";
  return "Detected intent: General enquiry";
}

// ---------------- trace pacing ----------------

const stepDelay = () => Number(process.env.TRACE_STEP_DELAY_MS ?? 260);
const sleep = (ms: number) => (ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve());

export class Tracer {
  constructor(
    private trace: TraceStep[],
    private emit: (e: AgentEvent) => void,
    /** false for live calls: the client paces the animation, the voice must not wait on it */
    private paced = true,
  ) {}

  /** Upsert a step by id and stream it. Pauses briefly so each step is readable on screen. */
  async step(id: string, label: string, status: TraceStatus, tool?: ToolName) {
    const step: TraceStep = { id, label, status, tool, at: toUtcIso(clinicNow()) };
    const i = this.trace.findIndex((t) => t.id === id);
    if (i === -1) this.trace.push(step);
    else this.trace[i] = { ...step, at: this.trace[i]!.at };
    this.emit({ type: "trace", step: i === -1 ? step : this.trace[i]! });
    if (this.paced) await sleep(stepDelay());
  }

  find(id: string) {
    return this.trace.find((t) => t.id === id);
  }
}

// ---------------- turn ----------------

export interface TurnInput {
  leadId?: string;
  text: string;
  channel: Channel;
  emit: (e: AgentEvent) => void;
  /** null = no Anthropic credentials. Defaults to the real client. */
  client?: AgentClient | null;
}

export async function runAgentTurn({
  leadId,
  text,
  channel,
  emit,
  client = defaultClient(),
}: TurnInput): Promise<void> {
  const turn = newId().slice(0, 8);
  const customerMsg: ChatMessage = {
    id: newId(),
    role: "customer",
    text,
    at: toUtcIso(clinicNow()),
  };

  const lead = await withDb((db) => {
    const l =
      (leadId && db.leads.find((x) => x.id === leadId)) || createLead(db, clinicNow(), channel);
    l.channel = channel;
    l.messages.push(customerMsg);
    l.updatedAt = customerMsg.at;
    return structuredClone(l);
  });
  emit({ type: "lead", leadId: lead.id, lead: leadView(await readDb(), lead) });
  emit({ type: "message", message: customerMsg });

  const trace = lead.trace ?? [];
  const t = new Tracer(trace, emit);
  const history = (lead.agentHistory ?? []) as BetaMessageParam[];
  let availability = lead.availability;
  const firstTurn = lead.messages.filter((m) => m.role === "customer").length === 1;
  const aiMessages: ChatMessage[] = [];

  const persist = () =>
    withDb((db) => {
      const l = db.leads.find((x) => x.id === lead.id);
      if (!l) return;
      l.agentHistory = history;
      l.trace = trace;
      l.availability = availability;
      l.messages.push(...aiMessages.filter((m) => !l.messages.some((x) => x.id === m.id)));
      l.updatedAt = l.messages.at(-1)?.at ?? l.updatedAt;
    });

  const say = (text: string, role: ChatMessage["role"] = "ai") => {
    const m: ChatMessage = { id: newId(), role, text, at: toUtcIso(clinicNow()) };
    aiMessages.push(m);
    emit({ type: "message", message: m });
  };

  // Close out whatever the previous turn was waiting for.
  if (t.find("await-selection")?.status === "waiting" && availability) {
    const choice = extractSlotChoice(text, availability.slots);
    if (choice) {
      await t.step("await-selection", "Awaiting customer selection", "complete");
      await t.step("selected", `Customer selected ${choice.label}`, "complete");
      availability = { ...availability, selected: choice.startsAt, state: "selected" };
      emit({ type: "availability", availability });
    }
  }
  if (t.find("collect-details")?.status === "waiting")
    await t.step("collect-details", "Collecting customer details…", "complete");

  if (firstTurn) {
    await t.step(`${turn}-in`, "Incoming enquiry received", "complete");
  }

  if (!(await readDb()).settings.aiAutoReply) {
    await t.step(`${turn}-off`, "AI auto-reply off — queued for the team", "waiting");
    await persist();
    emit({ type: "done" });
    return;
  }

  if (lead.aiPaused) {
    await t.step(`${turn}-paused`, "AI paused — clinic team is handling this chat", "waiting");
    await persist();
    emit({ type: "done" });
    return;
  }

  if (!client) {
    emit({
      type: "owner_error",
      message:
        "No AI key is set. Add GEMINI_API_KEY (free from Google AI Studio) to .env.local and restart the server to enable AI replies.",
    });
    await t.step(`${turn}-nokey`, "AI unavailable — API key missing", "failed");
    say(CUSTOMER_FALLBACK);
    await persist();
    emit({ type: "done" });
    return;
  }

  if (firstTurn) await t.step(`${turn}-intent`, "Understanding intent…", "running");
  history.push({ role: "user", content: text });
  emit({ type: "typing", on: true });

  let offeredThisTurn = false;
  let bookedThisTurn = false;
  let reply = "";

  try {
    for (let i = 0; i < MAX_ITERATIONS; i++) {
      const res = await client.create(requestParams(lead, clinicNow(), history));
      // Append verbatim (thinking blocks included) so the history stays valid for the next request.
      history.push({ role: "assistant", content: res.content });

      if (res.stop_reason === "refusal") {
        emit({
          type: "owner_error",
          message:
            "Claude declined to answer this message. Review the conversation in the dashboard.",
        });
        reply = CUSTOMER_FALLBACK;
        break;
      }
      if (res.stop_reason === "pause_turn") continue;

      const toolUses = res.content.filter(
        (b: BetaContentBlock): b is BetaToolUseBlock => b.type === "tool_use",
      );
      if (toolUses.length === 0 || res.stop_reason !== "tool_use") {
        reply = res.content
          .flatMap((b: BetaContentBlock) => (b.type === "text" ? [b.text] : []))
          // Gemini may split one reply across parts; they are contiguous text.
          .join("")
          .replace(/\s+/g, " ")
          .trim();
        break;
      }

      if (firstTurn && t.find(`${turn}-intent`)?.status === "running")
        await t.step(`${turn}-intent`, intentLabel(toolUses.map((u) => u.name)), "complete");

      const results: BetaToolResultBlockParam[] = [];
      for (const use of toolUses) {
        const outcome = await executeWithTrace(
          use,
          lead.id,
          t,
          emit,
          turn,
          (a) => (availability = a),
          () => availability,
        );
        if (use.name === "check_availability" && outcome.ok) offeredThisTurn = true;
        if (use.name === "create_booking" && outcome.ok) bookedThisTurn = true;
        results.push({
          type: "tool_result",
          tool_use_id: use.id,
          content: JSON.stringify(
            outcome.ok
              ? outcome.data
              : { error: outcome.error, message: outcome.message, ...outcome.data },
          ),
          is_error: !outcome.ok,
        });
      }
      history.push({ role: "user", content: results });
    }
  } catch (e) {
    emit({ type: "owner_error", message: describeApiError(e) });
    console.error("[agent]", e);
    // Drop the dangling user turn so the next request starts from a valid history.
    while (history.length && history.at(-1)?.role === "user") history.pop();
    reply = CUSTOMER_FALLBACK;
  }

  if (firstTurn && t.find(`${turn}-intent`)?.status === "running")
    await t.step(`${turn}-intent`, intentLabel([]), "complete");
  emit({ type: "typing", on: false });
  say(reply || CUSTOMER_FALLBACK);

  const current = (await readDb()).leads.find((l) => l.id === lead.id);
  if (current && current.status !== "booked" && current.status !== "needs_human") {
    if (offeredThisTurn && availability?.slots.length)
      await t.step("await-selection", "Awaiting customer selection", "waiting");
    else if (availability?.state === "selected" && !bookedThisTurn)
      await t.step("collect-details", "Collecting customer details…", "waiting");
  }

  await persist();
  emit({ type: "done" });
}

export async function executeWithTrace(
  use: BetaToolUseBlock,
  leadId: string,
  t: Tracer,
  emit: (e: AgentEvent) => void,
  turn: string,
  setAvailability: (a: AvailabilityView) => void,
  getAvailability: () => AvailabilityView | undefined,
): Promise<ToolResult> {
  const now = clinicNow();
  const id = `${turn}-${use.id.slice(-6)}`;
  const name = use.name as ToolName;
  const input = (use.input ?? {}) as Record<string, unknown>;

  switch (name) {
    case "get_business_info": {
      await t.step(`${id}-info`, "Looking up clinic details…", "running", name);
      const r = await runTool(name, input, { leadId, now });
      await t.step(
        `${id}-info`,
        r.ok ? "Clinic details loaded" : "Clinic details unavailable",
        r.ok ? "complete" : "failed",
        name,
      );
      return r;
    }

    case "check_availability": {
      const db: Db = await readDb();
      const service =
        typeof input.service_name === "string"
          ? findService(db.services, input.service_name)
          : undefined;
      if (service) await t.step(`${id}-svc`, `Service identified: ${service.name}`, "complete");
      await t.step(`${id}-avail`, "Checking real-time availability…", "running", name);
      setAvailability({
        ...(getAvailability() ?? { slots: [] }),
        slots: [],
        selected: undefined,
        state: "checking",
      });
      emit({ type: "availability", availability: getAvailability()! });

      const r = await runTool(name, input, { leadId, now });
      if (!r.ok) {
        await t.step(`${id}-avail`, "Could not check availability", "failed", name);
        setAvailability({ slots: [], state: "idle" });
        emit({ type: "availability", availability: getAvailability()! });
        return r;
      }
      const slots = (r.data.slots as { starts_at: string; time: string }[]).map((s) => ({
        startsAt: s.starts_at,
        endsAt: DateTime.fromISO(s.starts_at)
          .plus({ minutes: r.data.duration_min as number })
          .toUTC()
          .toISO()!,
        label: s.time,
      }));
      await t.step(`${id}-avail`, "Checking real-time availability…", "complete", name);
      await t.step(
        `${id}-count`,
        slots.length
          ? `${slots.length} slot${slots.length === 1 ? "" : "s"} available`
          : "No slots available",
        slots.length ? "complete" : "waiting",
        name,
      );
      setAvailability({
        dateLabel: r.data.date_label as string,
        durationMin: r.data.duration_min as number,
        slots,
        state: slots.length ? "awaiting" : "none",
      });
      emit({ type: "availability", availability: getAvailability()! });
      await emitLead(emit, leadId);
      return r;
    }

    case "create_booking": {
      await t.step(`${id}-validate`, "Validating booking details…", "running", name);
      const r = await runTool(name, input, { leadId, now });
      if (!r.ok) {
        const label =
          r.error === "slot_unavailable"
            ? "Slot no longer available"
            : r.error === "invalid_phone"
              ? "Invalid mobile number"
              : r.error === "invalid_name"
                ? "Customer name missing"
                : "Booking details rejected";
        await t.step(`${id}-validate`, label, "failed", name);
        return r;
      }
      await t.step(`${id}-validate`, "Validating booking details…", "complete", name);
      await t.step(`${id}-reserved`, "Slot reserved", "complete", name);
      await t.step(`${id}-event`, "Creating calendar event…", "running", name);
      const db = await readDb();
      emit({ type: "calendar", calendar: await calendarSnapshot(db, clinicNow()) });
      await t.step(`${id}-event`, "Creating calendar event…", "complete", name);
      await t.step(`${id}-ok`, "Booking confirmed", "complete", name);
      const prev = getAvailability();
      if (prev) {
        setAvailability({ ...prev, selected: r.data.starts_at as string, state: "confirmed" });
        emit({ type: "availability", availability: getAvailability()! });
      }
      await emitLead(emit, leadId);
      await t.step(`${id}-lead`, "Lead status updated: Booked", "complete");
      const n = db.notifications.findLast(
        (x) => x.leadId === leadId && x.eventType === "booking_created",
      );
      if (n) emit({ type: "notice", notice: noticeView(n) });
      // create_booking notifies the owner through the same path as the notify_owner tool.
      await t.step(`${id}-notify`, "Owner notified", "complete", "notify_owner");
      return r;
    }

    case "notify_owner": {
      const r = await runTool(name, input, { leadId, now });
      if (r.ok && !r.data.deduplicated) {
        const n = (await readDb()).notifications.find((x) => x.id === r.data.notification_id);
        if (n) emit({ type: "notice", notice: noticeView(n) });
        await t.step(`${id}-notify`, "Owner notified", "complete", name);
      }
      return r;
    }

    case "record_customer_sentiment": {
      const before = (await readDb()).leads.find((l) => l.id === leadId);
      const prevMood = before?.mood;
      const prevConcerns = new Set(before?.concerns ?? []);
      const r = await runTool(name, input, { leadId, now });
      if (!r.ok) return r;
      const mood = r.data.mood as Mood;
      const fresh = (r.data.concerns as Concern[]).filter((c) => !prevConcerns.has(c));
      if (fresh.length)
        await t.step(
          `${id}-concern`,
          `Concern detected: ${fresh.map((c) => CONCERN_LABEL[c]).join(" · ")}`,
          "complete",
          name,
        );
      if (mood === "positive" && (prevMood === "negative" || prevMood === "hesitant")) {
        await t.step(`${id}-mood`, "Customer reassured — mood positive", "complete", name);
      } else if (
        !fresh.length &&
        mood !== prevMood &&
        (mood === "negative" || mood === "hesitant")
      ) {
        await t.step(`${id}-mood`, `Customer mood: ${MOOD_LABEL[mood]}`, "complete", name);
      }
      await emitLead(emit, leadId);
      return r;
    }

    case "escalate_to_human": {
      await t.step(`${id}-esc`, "Escalating to the clinic team…", "running", name);
      const r = await runTool(name, input, { leadId, now });
      if (!r.ok) {
        await t.step(`${id}-esc`, "Escalation failed", "failed", name);
        return r;
      }
      await t.step(`${id}-esc`, "Escalated to the clinic team", "complete", name);
      const db = await readDb();
      const lead = db.leads.find((l) => l.id === leadId);
      const sys = lead?.messages.findLast((m) => m.role === "system");
      if (sys) emit({ type: "message", message: sys });
      await emitLead(emit, leadId);
      await t.step(`${id}-lead`, "Lead status updated: Needs Human", "complete");
      const n = db.notifications.findLast(
        (x) => x.leadId === leadId && x.eventType === "escalation",
      );
      if (n) emit({ type: "notice", notice: noticeView(n) });
      await t.step(`${id}-alert`, "Owner alerted", "complete", "notify_owner");
      return r;
    }

    default: {
      const r = await runTool(use.name, input, { leadId, now });
      await t.step(`${id}-x`, "Unknown action skipped", "failed");
      return r;
    }
  }
}

async function emitLead(emit: (e: AgentEvent) => void, leadId: string) {
  const db = await readDb();
  const lead = db.leads.find((l) => l.id === leadId);
  if (lead) emit({ type: "lead", leadId, lead: leadView(db, lead) });
}

/** Owner-facing description of an API failure. Never sent to the customer. */
export function describeApiError(e: unknown): string {
  const errName = (e as { name?: string } | null)?.name;
  if (errName === "AbortError" || errName === "TimeoutError")
    return "Gemini did not answer in time on any configured model (free tier is overloaded). Try again in a minute.";
  if (e instanceof GeminiApiError) {
    if (e.status === 400) return `Gemini rejected the request (400): ${e.message}`;
    if (e.status === 401 || e.status === 403)
      return `Gemini rejected the API key (${e.status}). Check GEMINI_API_KEY.`;
    if (e.status === 404) return "Gemini model not found (404). Check GEMINI_MODEL.";
    if (e.status === 429)
      return "Gemini free-tier rate limit reached (429). Wait a minute and try again.";
    return `Gemini API error ${e.status}. The AI reply was skipped.`;
  }
  if (e instanceof Anthropic.AuthenticationError)
    return "Anthropic rejected the API key (401). Check ANTHROPIC_API_KEY.";
  if (e instanceof Anthropic.PermissionDeniedError)
    return "This API key cannot use the configured model (403).";
  if (e instanceof Anthropic.RateLimitError)
    return "Anthropic rate limit reached (429). The AI will recover; try again shortly.";
  if (e instanceof Anthropic.BadRequestError)
    return `Anthropic rejected the request (400): ${e.message}`;
  if (e instanceof Anthropic.APIConnectionError)
    return "Could not reach the Anthropic API. Check the network.";
  if (e instanceof Anthropic.APIError)
    return `Anthropic API error ${e.status ?? ""}. The AI reply was skipped.`;
  return "The AI agent hit an unexpected error. The customer received a holding reply.";
}
