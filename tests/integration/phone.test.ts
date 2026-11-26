import type { BetaMessage } from "@anthropic-ai/sdk/resources/beta/messages/messages";
import { beforeEach, describe, expect, it } from "vitest";
import { POST as demoMessage } from "@/app/api/demo/message/route";
import { runAgentTurn, type AgentClient, type AgentEvent } from "@/lib/server/agent";
import { readDb } from "@/lib/server/db";
import { withTempDb } from "./helpers";

withTempDb();
beforeEach(() => {
  process.env.TRACE_STEP_DELAY_MS = "0";
});

describe("phone channel", () => {
  it("tells the model it is a spoken call and stores the lead as a phone lead", async () => {
    let system = "";
    const client: AgentClient = {
      async create(p) {
        system = JSON.stringify(p.system);
        return {
          id: "m",
          type: "message",
          role: "assistant",
          model: "x",
          content: [{ type: "text", text: "Sure, let me help." }],
          stop_reason: "end_turn",
          stop_sequence: null,
          usage: { input_tokens: 1, output_tokens: 1 },
        } as unknown as BetaMessage;
      },
    };
    const events: AgentEvent[] = [];
    await runAgentTurn({
      text: "Hi, do you have cleaning tomorrow?",
      channel: "phone",
      emit: (e) => events.push(e),
      client,
    });
    expect(system).toContain("live phone call");
    expect(system).toContain("spoken aloud");
    expect(system).toContain("Priya");
    expect(system).not.toContain("writing on");
    expect((await readDb()).leads[0]?.channel).toBe("phone");
  });

  it("accepts phone in the demo message route", async () => {
    const res = await demoMessage(
      new Request("http://x/api/demo/message", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ channel: "phone" }),
      }),
    );
    expect(res.status).toBe(200);
    await res.text();
    expect((await readDb()).leads[0]?.channel).toBe("phone");
  });
});

describe("language", () => {
  it("instructs the model to reply in the caller's language, including Telugu", async () => {
    let system = "";
    const client: AgentClient = {
      async create(p) {
        system = JSON.stringify(p.system);
        return {
          id: "m",
          type: "message",
          role: "assistant",
          model: "x",
          content: [{ type: "text", text: "సరే." }],
          stop_reason: "end_turn",
          stop_sequence: null,
          usage: { input_tokens: 1, output_tokens: 1 },
        } as unknown as BetaMessage;
      },
    };
    await runAgentTurn({ text: "రేపు అపాయింట్‌మెంట్ ఉందా?", channel: "phone", emit: () => {}, client });
    expect(system).toMatch(/casual spoken Telugu mixed with everyday English words/);
    expect(system).toMatch(/casual Hinglish/);
    expect(system).toMatch(/switch when they switch/);
    expect(system).toMatch(/warm, experienced front-desk person/);
  });

  it("serves the Telugu script through the demo message route", async () => {
    const res = await demoMessage(
      new Request("http://x/api/demo/message", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ channel: "phone", scenario: "telugu" }),
      }),
    );
    expect(await res.text()).toContain("నమస్కారం");
  });
});
