import {
  ApiError,
  type GenerateContentParameters,
  type GenerateContentResponse,
  type Part,
} from "@google/genai";
import { beforeEach, describe, expect, it } from "vitest";
import { CUSTOMER_SCRIPT } from "@/lib/demo/script";
import { activeProvider, runAgentTurn, type AgentEvent } from "@/lib/server/agent";
import { readDb } from "@/lib/server/db";
import {
  fromGeminiResponse,
  geminiClient,
  geminiModels,
  resetGeminiRouting,
  toGeminiRequest,
} from "@/lib/server/gemini";
import { toolDefinitions } from "@/lib/server/tools";
import { withTempDb } from "./helpers";

withTempDb();
beforeEach(() => {
  process.env.TRACE_STEP_DELAY_MS = "0";
});

const reply = (parts: Part[], finishReason = "STOP") =>
  ({
    candidates: [{ content: { role: "model", parts }, finishReason }],
    responseId: "r1",
  }) as unknown as GenerateContentResponse;

describe("provider selection", () => {
  it("prefers an explicit LLM_PROVIDER, then Gemini, then Anthropic", () => {
    expect(activeProvider({})).toBeNull();
    expect(activeProvider({ GEMINI_API_KEY: "g" })).toBe("gemini");
    expect(activeProvider({ ANTHROPIC_API_KEY: "a" })).toBe("anthropic");
    expect(activeProvider({ GEMINI_API_KEY: "g", ANTHROPIC_API_KEY: "a" })).toBe("gemini");
    expect(
      activeProvider({ GEMINI_API_KEY: "g", ANTHROPIC_API_KEY: "a", LLM_PROVIDER: "anthropic" }),
    ).toBe("anthropic");
    expect(activeProvider({ LLM_PROVIDER: "gemini" })).toBeNull();
  });
});

describe("request translation", () => {
  it("maps system, tools and a tool-use history to Gemini contents", () => {
    const req = toGeminiRequest(
      {
        model: "ignored",
        max_tokens: 4096,
        system: [
          { type: "text", text: "You are the front desk." },
          { type: "text", text: "Lead LD-2041." },
        ],
        tools: toolDefinitions(),
        messages: [
          { role: "user", content: "cleaning tomorrow?" },
          {
            role: "assistant",
            content: [
              { type: "thinking", thinking: "", signature: "claude-sig" },
              {
                type: "tool_use",
                id: "call_1",
                name: "check_availability",
                input: { service_name: "Teeth Cleaning", requested_date: "tomorrow" },
                gemini_signature: "sig-1",
              },
            ] as never,
          },
          {
            role: "user",
            content: [
              {
                type: "tool_result",
                tool_use_id: "call_1",
                content: '{"slots":[{"time":"12:00 PM"}]}',
              },
            ],
          },
        ],
      },
      "gemini-test",
    );
    expect(req.model).toBe("gemini-test");
    expect(req.config?.systemInstruction).toBe("You are the front desk.\n\nLead LD-2041.");
    const decls = (
      req.config?.tools?.[0] as {
        functionDeclarations: { name: string; parametersJsonSchema: unknown }[];
      }
    ).functionDeclarations;
    expect(decls.map((d) => d.name)).toHaveLength(6);
    expect(JSON.stringify(decls)).not.toContain("additionalProperties");
    expect(req.contents).toEqual([
      { role: "user", parts: [{ text: "cleaning tomorrow?" }] },
      {
        role: "model",
        parts: [
          {
            functionCall: {
              id: "call_1",
              name: "check_availability",
              args: { service_name: "Teeth Cleaning", requested_date: "tomorrow" },
            },
            thoughtSignature: "sig-1",
          },
        ],
      },
      {
        role: "user",
        parts: [
          {
            functionResponse: {
              id: "call_1",
              name: "check_availability",
              response: { slots: [{ time: "12:00 PM" }] },
            },
          },
        ],
      },
    ]);
  });

  it("wraps tool errors so Gemini sees them as errors", () => {
    const req = toGeminiRequest(
      {
        model: "x",
        max_tokens: 10,
        messages: [
          {
            role: "assistant",
            content: [{ type: "tool_use", id: "c", name: "create_booking", input: {} }],
          },
          {
            role: "user",
            content: [
              {
                type: "tool_result",
                tool_use_id: "c",
                content: '{"error":"slot_unavailable"}',
                is_error: true,
              },
            ],
          },
        ],
      },
      "m",
    );
    expect((req.contents as { parts: Part[] }[])[1]!.parts[0]).toEqual({
      functionResponse: {
        id: "c",
        name: "create_booking",
        response: { error: { error: "slot_unavailable" } },
      },
    });
  });
});

describe("response translation", () => {
  it("turns function calls into tool_use and keeps the thought signature", () => {
    const m = fromGeminiResponse(
      reply([{ functionCall: { name: "get_business_info", args: {} }, thoughtSignature: "s" }]),
      "g",
    );
    expect(m.stop_reason).toBe("tool_use");
    expect(m.content[0]).toMatchObject({
      type: "tool_use",
      name: "get_business_info",
      input: {},
      gemini_signature: "s",
    });
    expect((m.content[0] as { id: string }).id).toMatch(/^call_/);
  });
  it("returns text replies, hides thought parts, and maps blocks to refusal", () => {
    const m = fromGeminiResponse(
      reply([{ text: "planning", thought: true }, { text: "Yes, we have slots." }]),
      "g",
    );
    expect(m.stop_reason).toBe("end_turn");
    expect(m.content).toEqual([{ type: "text", text: "Yes, we have slots." }]);
    expect(fromGeminiResponse(reply([], "SAFETY"), "g").stop_reason).toBe("refusal");
    expect(
      fromGeminiResponse(
        { promptFeedback: { blockReason: "OTHER" } } as unknown as GenerateContentResponse,
        "g",
      ).stop_reason,
    ).toBe("refusal");
    expect(fromGeminiResponse(reply([{ text: "cut" }], "MAX_TOKENS"), "g").stop_reason).toBe(
      "max_tokens",
    );
  });
});

/** A scripted Gemini that answers from what the real tools returned. */
function scriptedGemini(seen: GenerateContentParameters[]) {
  return geminiClient(
    async (req) => {
      seen.push(structuredClone(req));
      const contents = req.contents as { role: string; parts: Part[] }[];
      const last = contents.at(-1)!;
      const userTexts = contents.filter(
        (c) => c.role === "user" && c.parts.some((p) => p.text),
      ).length;
      const lastResponse = last.parts.find((p) => p.functionResponse)?.functionResponse
        ?.response as Record<string, unknown> | undefined;

      if (userTexts === 1 && !lastResponse)
        return reply([
          {
            functionCall: {
              name: "check_availability",
              args: { service_name: "Teeth Cleaning", requested_date: "tomorrow" },
            },
            thoughtSignature: "t1",
          },
        ]);
      if (userTexts === 1) {
        const slots = lastResponse!.slots as { time: string }[];
        return reply([
          {
            text: `Yes. Tomorrow I have ${slots.map((s) => s.time).join(" and ")} available. Which works better?`,
          },
        ]);
      }
      if (userTexts === 2)
        return reply([
          { text: "Great. Please share your name and mobile number to confirm the appointment." },
        ]);
      if (!lastResponse) {
        const avail = contents
          .flatMap((c) => c.parts)
          .find((p) => p.functionResponse?.name === "check_availability")!.functionResponse!
          .response as {
          slots: { starts_at: string; time: string }[];
        };
        const startsAt = avail.slots.find((s) => s.time === "4:30 PM")!.starts_at;
        return reply([
          {
            functionCall: {
              name: "create_booking",
              args: {
                service_name: "Teeth Cleaning",
                starts_at: startsAt,
                customer_name: "Hemanth Kumar",
                customer_phone: "9876543210",
              },
            },
            thoughtSignature: "t3",
          },
        ]);
      }
      return reply([
        {
          text: `Booked. Your Teeth Cleaning appointment is tomorrow at ${lastResponse.time as string}. I've added it to the clinic calendar and notified the team.`,
        },
      ]);
    },
    ["gemini-test"],
  );
}

describe("model fallback", () => {
  const ok = reply([{ text: "hi" }]);
  const params = {
    model: "x",
    max_tokens: 10,
    messages: [{ role: "user" as const, content: "hi" }],
  };

  it("falls back on 503 / timeout, sticks to the model that answered, and stops on other errors", async () => {
    resetGeminiRouting();
    const tried: string[] = [];
    const flaky = geminiClient(
      async (req) => {
        tried.push(req.model);
        if (req.model === "a") throw new ApiError({ message: "high demand", status: 503 });
        if (req.model === "b") throw Object.assign(new Error("timeout"), { name: "TimeoutError" });
        return ok;
      },
      ["a", "b", "c"],
    );
    const m = await flaky.create(params);
    expect(m.model).toBe("c");
    expect(tried).toEqual(["a", "b", "c"]);
    tried.length = 0;
    await flaky.create(params);
    expect(tried).toEqual(["c"]); // sticky

    resetGeminiRouting();
    const bad = geminiClient(async () => {
      throw new ApiError({ message: "bad key", status: 403 });
    }, ["a", "b"]);
    await expect(bad.create(params)).rejects.toMatchObject({ status: 403 });
  });

  it("puts every call under a time limit and reads models from env", async () => {
    let signal: AbortSignal | undefined;
    await geminiClient(async (req) => ((signal = req.config?.abortSignal), ok), ["a"]).create(
      params,
    );
    expect(signal).toBeInstanceOf(AbortSignal);
    expect(geminiModels({ GEMINI_MODEL: "x", GEMINI_FALLBACK_MODELS: "y, x ,z" })).toEqual([
      "x",
      "y",
      "z",
    ]);
    expect(geminiModels({ GEMINI_FALLBACK_MODELS: "" })).toEqual(["gemini-3.8-flash"]);
  });
});

describe("full journey through Gemini", () => {
  it("books the Reel appointment with real tools and replays thought signatures", async () => {
    const seen: GenerateContentParameters[] = [];
    const client = scriptedGemini(seen);
    let leadId: string | undefined;
    const replies: string[] = [];
    for (const text of CUSTOMER_SCRIPT) {
      const events: AgentEvent[] = [];
      await runAgentTurn({
        text,
        leadId,
        channel: "whatsapp",
        emit: (e) => events.push(e),
        client,
      });
      leadId ??= (events.find((e) => e.type === "lead") as { leadId: string }).leadId;
      replies.push(
        ...events.flatMap((e) =>
          e.type === "message" && e.message.role === "ai" ? [e.message.text] : [],
        ),
      );
    }
    expect(replies).toEqual([
      "Yes. Tomorrow I have 12:00 PM and 4:30 PM available. Which works better?",
      "Great. Please share your name and mobile number to confirm the appointment.",
      "Booked. Your Teeth Cleaning appointment is tomorrow at 4:30 PM. I've added it to the clinic calendar and notified the team.",
    ]);
    const db = await readDb();
    expect(db.leads[0]).toMatchObject({ status: "booked", name: "Hemanth Kumar" });
    expect(db.appointments.filter((a) => a.source === "leaddesk")).toMatchObject([
      { startsAt: "2026-11-27T11:00:00Z" },
    ]);
    expect(db.leads[0]!.trace?.map((s) => s.label)).toHaveLength(14);

    // turn 3's request replays turn 1's function call with its thought signature
    const later = JSON.stringify(seen.at(-1)!.contents);
    expect(later).toContain('"thoughtSignature":"t1"');
    expect(later).toContain('"thoughtSignature":"t3"');
  });
});
