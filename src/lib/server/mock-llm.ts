import "server-only";
import type { BetaMessage } from "@anthropic-ai/sdk/resources/beta/messages/messages";
import type { AgentClient } from "./agent";

/**
 * A scripted stand-in for the model, used only when LLM_PROVIDER=mock (the end-to-end test).
 * It decides from the conversation which tool to call, and every tool still runs for real
 * against the real calendar, so availability and booking logic are exercised, not faked.
 */

type Block = Record<string, unknown>;

const msg = (content: Block[], stop_reason: "end_turn" | "tool_use"): BetaMessage =>
  ({
    id: `mock_${Math.random().toString(36).slice(2)}`,
    type: "message",
    role: "assistant",
    model: "mock",
    content,
    stop_reason,
    stop_sequence: null,
    usage: { input_tokens: 0, output_tokens: 0 },
  }) as unknown as BetaMessage;

const tool = (name: string, input: Record<string, unknown>) =>
  msg(
    [{ type: "tool_use", id: `toolu_${Math.random().toString(36).slice(2, 10)}`, name, input }],
    "tool_use",
  );
const say = (text: string) => msg([{ type: "text", text }], "end_turn");

export function mockClient(): AgentClient {
  return {
    async create(p) {
      const messages = p.messages as { role: string; content: unknown }[];
      const last = messages.at(-1)!;
      const afterTool =
        Array.isArray(last.content) &&
        (last.content as Block[]).some((b) => b.type === "tool_result");
      const userTurns = messages.filter((m) => m.role === "user" && typeof m.content === "string");
      const text = String(userTurns.at(-1)?.content ?? "");
      const results = messages
        .flatMap((m) => (Array.isArray(m.content) ? (m.content as Block[]) : []))
        .filter((b) => b.type === "tool_result")
        .map((b) => JSON.parse(String(b.content)) as Record<string, unknown>);
      const slots = (results.find((r) => Array.isArray(r.slots))?.slots ?? []) as {
        starts_at: string;
        time: string;
      }[];

      if (userTurns.length === 1) {
        if (!afterTool)
          return tool("check_availability", {
            service_name: "Teeth Cleaning",
            requested_date: "tomorrow",
          });
        return say(
          `Yes! Tomorrow I've got ${slots.map((s) => s.time).join(" and ")}. Which one works better for you?`,
        );
      }
      const phone = /\d[\d\s-]{8,}\d/.exec(text)?.[0];
      if (!phone) return say("Lovely. Could you tell me your name and mobile number?");
      const chosen = slots.find((s) => s.time === "4:30 PM") ?? slots[0];
      if (!afterTool && chosen) {
        return tool("create_booking", {
          service_name: "Teeth Cleaning",
          starts_at: chosen.starts_at,
          customer_name: text.split(/[,\d]/)[0]!.trim() || "Guest",
          customer_phone: phone,
        });
      }
      const booked = results.find((r) => r.status === "confirmed");
      return say(
        booked
          ? `All booked! Teeth Cleaning ${String(booked.date_label).split(" · ")[0]!.toLowerCase()} at ${String(booked.time)}.`
          : "Sorry, that time just went. Would you like another slot?",
      );
    },
  };
}
