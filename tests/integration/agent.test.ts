import Anthropic from "@anthropic-ai/sdk";
import type {
  BetaMessage,
  BetaMessageParam,
} from "@anthropic-ai/sdk/resources/beta/messages/messages";
import { beforeEach, describe, expect, it } from "vitest";
import { CUSTOMER_SCRIPT } from "@/lib/demo/script";
import { runAgentTurn, type AgentClient, type AgentEvent } from "@/lib/server/agent";
import { readDb } from "@/lib/server/db";
import { withTempDb } from "./helpers";

withTempDb();
beforeEach(() => {
  process.env.TRACE_STEP_DELAY_MS = "0";
});

type Params = Parameters<AgentClient["create"]>[0];
type Block = Record<string, unknown>;

function msg(content: Block[], stop_reason: string): BetaMessage {
  return {
    id: `msg_${Math.random().toString(36).slice(2)}`,
    type: "message",
    role: "assistant",
    model: "claude-opus-5-5",
    content,
    stop_reason,
    stop_sequence: null,
    usage: { input_tokens: 10, output_tokens: 10 },
  } as unknown as BetaMessage;
}
const text = (t: string) =>
  msg(
    [
      { type: "thinking", thinking: "", signature: "sig" },
      { type: "text", text: t },
    ],
    "end_turn",
  );
const toolUse = (name: string, input: Block) =>
  msg(
    [
      { type: "thinking", thinking: "", signature: "sig" },
      {
        type: "tool_use",
        id: `toolu_${name}${Math.random().toString(36).slice(2, 8)}`,
        name,
        input,
      },
    ],
    "tool_use",
  );

/** Last tool_result JSON in the request, i.e. what the real tool returned. */
function lastToolResult(p: Params): Record<string, unknown> {
  const last = p.messages.at(-1) as BetaMessageParam;
  const block = (last.content as unknown as Block[]).find((b) => b.type === "tool_result")!;
  return JSON.parse(block.content as string);
}

/** A scripted stand-in for Claude that decides from the conversation, using real tool output. */
function scriptedClaude(calls: Params[]): AgentClient {
  return {
    async create(p) {
      calls.push(structuredClone(p));
      const last = p.messages.at(-1)!;
      const lastIsToolResult =
        Array.isArray(last.content) &&
        (last.content as unknown as Block[]).some((b) => b.type === "tool_result");
      const userTexts = p.messages
        .filter((m) => m.role === "user" && typeof m.content === "string")
        .map((m) => m.content as string);
      const turn = userTexts.length;

      if (turn === 1 && !lastIsToolResult)
        return toolUse("check_availability", {
          service_name: "Teeth Cleaning",
          requested_date: "tomorrow",
        });
      if (turn === 1) {
        const r = lastToolResult(p) as { slots: { time: string }[] };
        return text(
          `Yes. Tomorrow I have ${r.slots.map((s) => s.time).join(" and ")} available. Which works better?`,
        );
      }
      if (turn === 2)
        return text("Great. Please share your name and mobile number to confirm the appointment.");
      if (turn === 3 && !lastIsToolResult) {
        // starts_at copied from the earlier check_availability result in the history
        const earlier = p.messages
          .flatMap((m) => (Array.isArray(m.content) ? (m.content as unknown as Block[]) : []))
          .find((b) => b.type === "tool_result")!;
        const slots = JSON.parse(earlier.content as string).slots as {
          starts_at: string;
          time: string;
        }[];
        const chosen = slots.find((s) => s.time === "4:30 PM")!;
        return toolUse("create_booking", {
          service_name: "Teeth Cleaning",
          starts_at: chosen.starts_at,
          customer_name: "Hemanth Kumar",
          customer_phone: "9876543210",
        });
      }
      const r = lastToolResult(p) as { time: string };
      return text(
        `Booked. Your Teeth Cleaning appointment is tomorrow at ${r.time}. I've added it to the clinic calendar and notified the team.`,
      );
    },
  };
}

async function turn(text: string, client: AgentClient | null, leadId?: string) {
  const events: AgentEvent[] = [];
  await runAgentTurn({ text, leadId, channel: "whatsapp", emit: (e) => events.push(e), client });
  const id =
    events.find((e) => e.type === "lead")?.type === "lead"
      ? (events.find((e) => e.type === "lead") as { leadId: string }).leadId
      : undefined;
  return { events, leadId: id! };
}
const traceLabels = (events: AgentEvent[]) =>
  events.flatMap((e) => (e.type === "trace" ? [`${e.step.label}|${e.step.status}`] : []));
const aiReplies = (events: AgentEvent[]) =>
  events.flatMap((e) => (e.type === "message" && e.message.role === "ai" ? [e.message.text] : []));

describe("Claude tool-calling flow (scripted Claude, real tools)", () => {
  it("runs the full Reel journey: availability → selection → details → booking", async () => {
    const calls: Params[] = [];
    const claude = scriptedClaude(calls);

    const t1 = await turn(CUSTOMER_SCRIPT[0], claude);
    expect(aiReplies(t1.events)).toEqual([
      "Yes. Tomorrow I have 12:00 PM and 4:30 PM available. Which works better?",
    ]);
    expect(traceLabels(t1.events)).toEqual([
      "Incoming enquiry received|complete",
      "Understanding intent…|running",
      "Detected intent: Appointment booking|complete",
      "Service identified: Teeth Cleaning|complete",
      "Checking real-time availability…|running",
      "Checking real-time availability…|complete",
      "2 slots available|complete",
      "Awaiting customer selection|waiting",
    ]);
    const avail = t1.events.filter((e) => e.type === "availability").at(-1);
    expect(avail).toMatchObject({
      availability: {
        state: "awaiting",
        durationMin: 30,
        slots: [{ label: "12:00 PM" }, { label: "4:30 PM" }],
      },
    });

    const t2 = await turn(CUSTOMER_SCRIPT[1], claude, t1.leadId);
    expect(traceLabels(t2.events)).toEqual([
      "Awaiting customer selection|complete",
      "Customer selected 4:30 PM|complete",
      "Collecting customer details…|waiting",
    ]);
    expect(aiReplies(t2.events)).toEqual([
      "Great. Please share your name and mobile number to confirm the appointment.",
    ]);

    const t3 = await turn(CUSTOMER_SCRIPT[2], claude, t1.leadId);
    expect(traceLabels(t3.events)).toEqual([
      "Collecting customer details…|complete",
      "Validating booking details…|running",
      "Validating booking details…|complete",
      "Slot reserved|complete",
      "Creating calendar event…|running",
      "Creating calendar event…|complete",
      "Booking confirmed|complete",
      "Lead status updated: Booked|complete",
      "Owner notified|complete",
    ]);
    expect(aiReplies(t3.events)).toEqual([
      "Booked. Your Teeth Cleaning appointment is tomorrow at 4:30 PM. I've added it to the clinic calendar and notified the team.",
    ]);
    expect(t3.events.find((e) => e.type === "notice")).toMatchObject({
      notice: { title: "New booking" },
    });
    expect(t3.events.findLast((e) => e.type === "lead")).toMatchObject({
      lead: { status: "booked", name: "Hemanth Kumar", phone: "9876543210" },
    });
    const cal = t3.events.find((e) => e.type === "calendar");
    expect(
      cal?.type === "calendar" && cal.calendar.events.find((e) => e.kind === "new")?.title,
    ).toBe("Teeth Cleaning — Hemanth Kumar");

    // 13 distinct steps across the journey, all ending complete
    const db = await readDb();
    const lead = db.leads.find((l) => l.id === t1.leadId)!;
    expect(lead.trace?.map((s) => s.label)).toEqual([
      "Incoming enquiry received",
      "Detected intent: Appointment booking",
      "Service identified: Teeth Cleaning",
      "Checking real-time availability…",
      "2 slots available",
      "Awaiting customer selection",
      "Customer selected 4:30 PM",
      "Collecting customer details…",
      "Validating booking details…",
      "Slot reserved",
      "Creating calendar event…",
      "Booking confirmed",
      "Lead status updated: Booked",
      "Owner notified",
    ]);
    expect(lead.trace?.every((s) => s.status === "complete")).toBe(true);
    expect(lead.messages.map((m) => m.role)).toEqual([
      "customer",
      "ai",
      "customer",
      "ai",
      "customer",
      "ai",
    ]);
    expect(db.appointments.filter((a) => a.source === "leaddesk")).toHaveLength(1);
  });

  it("sends the request Claude needs: model, strict tools, effort, fallbacks, lead context, verbatim history", async () => {
    const calls: Params[] = [];
    const claude = scriptedClaude(calls);
    const t1 = await turn(CUSTOMER_SCRIPT[0], claude);
    await turn(CUSTOMER_SCRIPT[1], claude, t1.leadId);

    const first = calls[0]!;
    expect(first).toMatchObject({
      model: "claude-opus-5-5",
      tool_choice: { type: "auto" },
      output_config: { effort: "low" },
      fallbacks: "default",
    });
    expect(first.betas).toContain("server-side-fallback-2026-07-01");
    expect(first.tools?.map((t) => (t as { name: string }).name)).toHaveLength(6);
    expect(JSON.stringify(first.system)).toContain(t1.leadId);
    expect(JSON.stringify(first.system)).toMatch(/tomorrow is Friday, 27 November 2026/);

    // turn 2 replays turn 1 exactly, thinking blocks included, plus the new user message
    const second = calls.at(-1)!;
    const replayed = second.messages.slice(0, -1);
    expect(replayed).toHaveLength(4); // user, assistant(tool_use), user(tool_result), assistant(text)
    expect(JSON.stringify(replayed)).toContain('"signature":"sig"');
    expect(second.messages.at(-1)).toEqual({ role: "user", content: CUSTOMER_SCRIPT[1] });
  });
});

describe("failure handling", () => {
  it("missing API key: owner error, polite customer reply, no crash", async () => {
    const { events } = await turn("Hi", null);
    expect(events.find((e) => e.type === "owner_error")).toMatchObject({
      message: expect.stringContaining("GEMINI_API_KEY"),
    });
    expect(aiReplies(events)).toEqual([
      "Thanks for your message. Our team will get back to you shortly.",
    ]);
    expect(events.at(-1)).toEqual({ type: "done" });
  });

  it("API failure: owner sees the cause, customer sees no internals, history stays valid", async () => {
    const failing: AgentClient = {
      create: async () => {
        throw new Anthropic.RateLimitError(
          429,
          { type: "error", error: { type: "rate_limit_error", message: "slow down" } },
          "slow down",
          new Headers(),
        );
      },
    };
    const { events, leadId } = await turn("Hi, cleaning tomorrow?", failing);
    expect(events.find((e) => e.type === "owner_error")).toMatchObject({
      message: expect.stringContaining("429"),
    });
    const replies = aiReplies(events);
    expect(replies).toHaveLength(1);
    expect(replies[0]).not.toMatch(/429|rate|error|anthropic/i);
    const lead = (await readDb()).leads.find((l) => l.id === leadId)!;
    expect(lead.agentHistory).toEqual([]);
  });

  it("refusal: holding reply and owner alert", async () => {
    const refusing: AgentClient = { create: async () => msg([], "refusal") };
    const { events } = await turn("hello", refusing);
    expect(events.some((e) => e.type === "owner_error")).toBe(true);
    expect(aiReplies(events)).toEqual([
      "Thanks for your message. Our team will get back to you shortly.",
    ]);
  });
});

describe("escalation flow", () => {
  it("escalates an emergency, pauses the AI and stops later auto-replies", async () => {
    let calls = 0;
    const claude: AgentClient = {
      async create(p) {
        calls++;
        const last = p.messages.at(-1)!;
        if (typeof last.content === "string") {
          const leadId = /lead id is (LD-\d+)/.exec(JSON.stringify(p.system))![1];
          return toolUse("escalate_to_human", {
            lead_id: leadId,
            reason: "Severe pain and swelling",
            urgency: "emergency",
          });
        }
        return text(
          "I'm sorry you're in pain. Our team will call you right away on +91 40 4000 1234.",
        );
      },
    };
    const t1 = await turn("My jaw is swollen and the pain is unbearable", claude);
    expect(traceLabels(t1.events)).toContain("Lead status updated: Needs Human|complete");
    expect(t1.events.find((e) => e.type === "notice")).toMatchObject({
      notice: { tone: "danger" },
    });
    expect(t1.events.some((e) => e.type === "message" && e.message.role === "system")).toBe(true);
    expect(t1.events.findLast((e) => e.type === "lead")).toMatchObject({
      lead: { status: "needs_human", urgency: "High" },
    });

    const before = calls;
    const t2 = await turn("Hello? Anyone?", claude, t1.leadId);
    expect(calls).toBe(before); // AI paused: Claude not called
    expect(aiReplies(t2.events)).toEqual([]);
    expect(traceLabels(t2.events)).toContain(
      "AI paused — clinic team is handling this chat|waiting",
    );
  });
});
