import type {
  BetaMessage,
  BetaMessageParam,
} from "@anthropic-ai/sdk/resources/beta/messages/messages";
import { beforeEach, describe, expect, it } from "vitest";
import { POST as demoMessage } from "@/app/api/demo/message/route";
import { SCENARIOS } from "@/lib/demo/script";
import { runAgentTurn, type AgentClient, type AgentEvent } from "@/lib/server/agent";
import { readDb } from "@/lib/server/db";
import { runTool } from "@/lib/server/tools";
import { getLead, newLeadCtx, withTempDb } from "./helpers";

withTempDb();
beforeEach(() => {
  process.env.TRACE_STEP_DELAY_MS = "0";
});

describe("record_customer_sentiment tool", () => {
  it("keeps the first mood, tracks the current one and merges concerns", async () => {
    const ctx = await newLeadCtx();
    expect(
      await runTool(
        "record_customer_sentiment",
        { mood: "hesitant", concerns: ["price", "anxiety"] },
        ctx,
      ),
    ).toMatchObject({ ok: true });
    await runTool("record_customer_sentiment", { mood: "positive", concerns: ["price"] }, ctx);
    expect(await getLead(ctx.leadId)).toMatchObject({
      moodStart: "hesitant",
      mood: "positive",
      concerns: ["price", "anxiety"],
    });
    expect((await readDb()).audit.filter((a) => a.action === "lead.sentiment")).toHaveLength(2);
  });

  it("rejects unknown moods and concerns", async () => {
    const ctx = await newLeadCtx();
    expect(
      await runTool("record_customer_sentiment", { mood: "furious", concerns: [] }, ctx),
    ).toMatchObject({ error: "invalid_input" });
    expect(
      await runTool("record_customer_sentiment", { mood: "negative", concerns: ["weather"] }, ctx),
    ).toMatchObject({ error: "invalid_input" });
  });
});

type Block = Record<string, unknown>;
const msg = (content: Block[], stop_reason: string) =>
  ({
    id: "m",
    type: "message",
    role: "assistant",
    model: "x",
    content,
    stop_reason,
    stop_sequence: null,
    usage: { input_tokens: 1, output_tokens: 1 },
  }) as unknown as BetaMessage;
let n = 0;
const callTools = (...calls: [string, Block][]) =>
  msg(
    calls.map(([name, input]) => ({ type: "tool_use", id: `toolu_${n++}`, name, input })),
    "tool_use",
  );
const say = (text: string) => msg([{ type: "text", text }], "end_turn");

/** Scripted model for the hesitant journey; booking details come from the real tool results. */
function hesitantModel(): AgentClient {
  return {
    async create(p) {
      const last = p.messages.at(-1)! as BetaMessageParam;
      const afterTools = Array.isArray(last.content);
      const turn = p.messages.filter(
        (m) => m.role === "user" && typeof m.content === "string",
      ).length;
      const results = p.messages
        .flatMap((m) => (Array.isArray(m.content) ? (m.content as unknown as Block[]) : []))
        .filter((b) => b.type === "tool_result")
        .map((b) => JSON.parse(b.content as string) as Record<string, unknown>);

      if (turn === 1 && !afterTools)
        return callTools(
          ["record_customer_sentiment", { mood: "hesitant", concerns: ["price", "anxiety"] }],
          ["get_business_info", {}],
        );
      if (turn === 1) {
        const info = results.find((r) => r.services) as {
          services: { name: string; price_inr: number; duration_min: number }[];
        };
        const c = info.services.find((s) => s.name === "Teeth Cleaning")!;
        return say(
          `That's completely fair. Cleaning is ₹${c.price_inr} for a ${c.duration_min}-minute visit, and you can tell the dentist about last time so they go at your pace. Shall I check tomorrow?`,
        );
      }
      if (turn === 2 && !afterTools)
        return callTools(
          ["record_customer_sentiment", { mood: "positive", concerns: [] }],
          ["check_availability", { service_name: "Teeth Cleaning", requested_date: "tomorrow" }],
        );
      if (turn === 2) {
        const avail = results.find((r) => r.slots) as { slots: { time: string }[] };
        return say(
          `Tomorrow I have ${avail.slots.map((s) => s.time).join(" and ")} available. Which works better?`,
        );
      }
      if (turn === 3)
        return say("Great. Please share your name and mobile number to confirm the appointment.");
      if (!afterTools) {
        const avail = results.find((r) => r.slots) as {
          slots: { starts_at: string; time: string }[];
        };
        const s = avail.slots.find((x) => x.time === "4:30 PM")!;
        return callTools([
          "create_booking",
          {
            service_name: "Teeth Cleaning",
            starts_at: s.starts_at,
            customer_name: "Hemanth Kumar",
            customer_phone: "9876543210",
          },
        ]);
      }
      return say(
        "Booked. Your Teeth Cleaning appointment is tomorrow at 4:30 PM. I've added it to the clinic calendar and notified the team.",
      );
    },
  };
}

describe("hesitant customer journey", () => {
  it("records the worry, reassures with real facts, turns positive and books", async () => {
    const model = hesitantModel();
    let leadId: string | undefined;
    const trace: string[] = [];
    const replies: string[] = [];
    let moodEvents: unknown[] = [];
    for (const text of SCENARIOS.hesitant.lines) {
      const events: AgentEvent[] = [];
      await runAgentTurn({
        text,
        leadId,
        channel: "instagram",
        emit: (e) => events.push(e),
        client: model,
      });
      leadId ??= (events.find((e) => e.type === "lead") as { leadId: string }).leadId;
      trace.push(
        ...events.flatMap((e) =>
          e.type === "trace" && e.step.status !== "running" ? [e.step.label] : [],
        ),
      );
      replies.push(
        ...events.flatMap((e) =>
          e.type === "message" && e.message.role === "ai" ? [e.message.text] : [],
        ),
      );
      moodEvents = [
        ...moodEvents,
        ...events
          .filter((e) => e.type === "lead")
          .map((e) => (e as { lead: { mood?: string } }).lead.mood),
      ];
    }

    expect(trace).toContain("Concern detected: Price · Anxiety");
    expect(trace).toContain("Customer reassured — mood positive");
    expect(trace.indexOf("Concern detected: Price · Anxiety")).toBeLessThan(
      trace.indexOf("Customer reassured — mood positive"),
    );
    expect(trace).toContain("Booking confirmed");
    expect(replies[0]).toContain("₹999"); // price came from get_business_info, not invented
    expect(replies.at(-1)).toMatch(/^Booked\./);
    expect(moodEvents).toContain("hesitant");

    const lead = await getLead(leadId!);
    expect(lead).toMatchObject({
      moodStart: "hesitant",
      mood: "positive",
      concerns: ["price", "anxiety"],
      status: "booked",
      channel: "instagram",
    });
  });
});

describe("demo message route", () => {
  it("sends the chosen scenario's next customer line", async () => {
    const res = await demoMessage(
      new Request("http://x/api/demo/message", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ scenario: "hesitant" }),
      }),
    );
    const body = await res.text();
    expect(body).toContain(JSON.stringify(SCENARIOS.hesitant.lines[0]).slice(1, -1));
  });
});
