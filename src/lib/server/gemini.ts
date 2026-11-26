import "server-only";
import type {
  BetaMessage,
  BetaMessageParam,
} from "@anthropic-ai/sdk/resources/beta/messages/messages";
import {
  ApiError,
  FunctionCallingConfigMode,
  GoogleGenAI,
  ThinkingLevel,
  type Content,
  type GenerateContentParameters,
  type GenerateContentResponse,
  type Part,
} from "@google/genai";
import { randomUUID } from "node:crypto";
import type { AgentClient } from "./agent";

export const GEMINI_DEFAULT_MODEL = "gemini-3.8-flash";
/** Tried in order when the primary model is overloaded (free-tier 503s, 429s and hangs). */
export const GEMINI_DEFAULT_FALLBACKS = [
  "gemini-3-flash-preview",
  "gemini-3.5-flash-lite",
  "gemini-flash-lite-latest",
];
const CALL_TIMEOUT_MS = Number(process.env.GEMINI_TIMEOUT_MS ?? 12_000);
const STICKY_MS = 5 * 60_000;

export function geminiModels(env: Record<string, string | undefined> = process.env): string[] {
  const primary = env.GEMINI_MODEL || GEMINI_DEFAULT_MODEL;
  const fallbacks =
    env.GEMINI_FALLBACK_MODELS !== undefined
      ? env.GEMINI_FALLBACK_MODELS.split(",")
          .map((m) => m.trim())
          .filter(Boolean)
      : GEMINI_DEFAULT_FALLBACKS;
  return [...new Set([primary, ...fallbacks])];
}

/** Overload, quota, missing-model and timeout errors are worth trying on another model; anything else is not. */
export function isRetryable(e: unknown): boolean {
  // 404: this key or API version doesn't serve that model; another may.
  if (e instanceof ApiError) return e.status === 404 || e.status === 429 || e.status >= 500;
  const name = (e as { name?: string } | null)?.name;
  return name === "AbortError" || name === "TimeoutError";
}

// ponytail: per-process sticky routing. The model that last answered is tried first for a few
// minutes, so one overloaded model costs a single timeout, not one per message.
// Kept on globalThis so every route (reset warm-up, chat, demo message) shares one route choice.
const routing = globalThis as typeof globalThis & {
  __leaddeskGeminiSticky?: { model: string; until: number } | null;
};

/**
 * Gemini behind the same AgentClient seam the agent uses for Claude.
 *
 * The agent keeps one provider-neutral history (Anthropic message shape). This adapter translates
 * each request to Gemini and the reply back, so the tool loop, tools, trace and tests are shared.
 * Gemini's thought signatures ride along on the history blocks (`gemini_signature`) because
 * Gemini requires them back on later turns that continue a function call.
 *
 * Each call has a time limit; on overload it falls back through `models`, much like Claude's
 * server-side fallback.
 */
export function geminiClient(
  generate: (req: GenerateContentParameters) => Promise<GenerateContentResponse>,
  models: string[] = geminiModels(),
  timeoutMs = CALL_TIMEOUT_MS,
): AgentClient {
  return {
    async create(params) {
      const now = Date.now();
      const sticky = routing.__leaddeskGeminiSticky;
      const order =
        sticky && sticky.until > now && models.includes(sticky.model)
          ? [sticky.model, ...models.filter((m) => m !== sticky.model)]
          : models;
      let lastError: unknown;
      for (const model of order) {
        const req = toGeminiRequest(params, model);
        req.config = { ...req.config, abortSignal: AbortSignal.timeout(timeoutMs) };
        try {
          const res = await generate(req);
          routing.__leaddeskGeminiSticky =
            model === models[0] ? null : { model, until: Date.now() + STICKY_MS };
          return fromGeminiResponse(res, model);
        } catch (e) {
          lastError = e;
          if (!isRetryable(e)) throw e;
          console.warn(
            `[gemini] ${model} unavailable (${e instanceof ApiError ? e.status : (e as Error).name}); trying next model`,
          );
        }
      }
      throw lastError;
    },
  };
}

/**
 * Finds a responsive model ahead of the first customer message (sets the sticky route).
 * Sends a one-word prompt with no customer data. Never throws.
 */
export async function warmGemini(client: AgentClient): Promise<string | null> {
  try {
    const res = await client.create({
      model: "warmup",
      max_tokens: 16,
      messages: [{ role: "user", content: "Reply with OK." }],
    });
    return res.model;
  } catch {
    return null;
  }
}

export function resetGeminiRouting() {
  routing.__leaddeskGeminiSticky = null;
}

export function defaultGeminiClient(apiKey: string): AgentClient {
  // v1beta: preview and newest flash models are only served there.
  const ai = new GoogleGenAI({ apiKey, apiVersion: "v1beta" });
  return geminiClient((req) => ai.models.generateContent(req));
}

type Params = Parameters<AgentClient["create"]>[0];
type AnyBlock = Record<string, unknown> & { type: string };

/** Gemini's schema dialect rejects some JSON Schema keywords; Zod still enforces them server-side. */
function geminiSchema(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(geminiSchema);
  if (node && typeof node === "object") {
    return Object.fromEntries(
      Object.entries(node)
        .filter(([k]) => k !== "additionalProperties" && k !== "$schema")
        .map(([k, v]) => [k, geminiSchema(v)]),
    );
  }
  return node;
}

export function toGeminiRequest(params: Params, model: string): GenerateContentParameters {
  const system = Array.isArray(params.system)
    ? params.system.map((b) => ("text" in b ? b.text : "")).join("\n\n")
    : (params.system ?? "");

  // tool_result blocks only carry the call id; Gemini also wants the function name.
  const toolNames = new Map<string, string>();
  for (const m of params.messages) {
    if (m.role === "assistant" && Array.isArray(m.content)) {
      for (const b of m.content as unknown as AnyBlock[])
        if (b.type === "tool_use") toolNames.set(b.id as string, b.name as string);
    }
  }

  const contents: Content[] = params.messages.map((m: BetaMessageParam) => ({
    role: m.role === "assistant" ? "model" : "user",
    parts: toParts(m, toolNames),
  }));

  return {
    model,
    contents: contents.filter((c) => c.parts && c.parts.length > 0),
    config: {
      systemInstruction: system,
      maxOutputTokens: params.max_tokens,
      // Lowest thinking that still plans tool calls well; keeps chat replies fast.
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      tools: [
        {
          functionDeclarations: (params.tools ?? []).map((t) => {
            const tool = t as { name: string; description?: string; input_schema: unknown };
            return {
              name: tool.name,
              description: tool.description,
              parametersJsonSchema: geminiSchema(tool.input_schema),
            };
          }),
        },
      ],
      toolConfig: { functionCallingConfig: { mode: FunctionCallingConfigMode.AUTO } },
    },
  };
}

function toParts(m: BetaMessageParam, toolNames: Map<string, string>): Part[] {
  if (typeof m.content === "string") return [{ text: m.content }];
  const parts: Part[] = [];
  for (const b of m.content as unknown as AnyBlock[]) {
    const signature =
      typeof b.gemini_signature === "string" ? { thoughtSignature: b.gemini_signature } : {};
    if (b.type === "text" && typeof b.text === "string" && b.text)
      parts.push({ text: b.text, ...signature });
    else if (b.type === "tool_use")
      parts.push({
        functionCall: {
          id: b.id as string,
          name: b.name as string,
          args: (b.input ?? {}) as Record<string, unknown>,
        },
        ...signature,
      });
    else if (b.type === "tool_result") {
      const raw = typeof b.content === "string" ? b.content : JSON.stringify(b.content ?? "");
      let response: Record<string, unknown>;
      try {
        const parsed: unknown = JSON.parse(raw);
        response =
          parsed && typeof parsed === "object" && !Array.isArray(parsed)
            ? (parsed as Record<string, unknown>)
            : { output: parsed };
      } catch {
        response = { output: raw };
      }
      const id = b.tool_use_id as string;
      parts.push({
        functionResponse: {
          id,
          name: toolNames.get(id) ?? "unknown",
          response: b.is_error ? { error: response } : response,
        },
      });
    }
    // Claude thinking blocks (if the provider was switched mid-chat) are skipped.
  }
  return parts;
}

const REFUSAL_REASONS = new Set([
  "SAFETY",
  "PROHIBITED_CONTENT",
  "BLOCKLIST",
  "SPII",
  "RECITATION",
]);

export function fromGeminiResponse(res: GenerateContentResponse, model: string): BetaMessage {
  const candidate = res.candidates?.[0];
  const content: AnyBlock[] = [];
  for (const p of candidate?.content?.parts ?? []) {
    const signature = p.thoughtSignature ? { gemini_signature: p.thoughtSignature } : {};
    if (p.thought) continue; // internal reasoning summaries are never shown to the customer
    if (p.functionCall?.name) {
      content.push({
        type: "tool_use",
        id: p.functionCall.id || `call_${randomUUID().slice(0, 12)}`,
        name: p.functionCall.name,
        input: p.functionCall.args ?? {},
        ...signature,
      });
    } else if (typeof p.text === "string" && p.text) {
      content.push({ type: "text", text: p.text, ...signature });
    }
  }

  const finish = String(candidate?.finishReason ?? "");
  const blocked = Boolean(res.promptFeedback?.blockReason) || REFUSAL_REASONS.has(finish);
  const stop_reason = content.some((b) => b.type === "tool_use")
    ? "tool_use"
    : blocked
      ? "refusal"
      : finish === "MAX_TOKENS"
        ? "max_tokens"
        : "end_turn";

  return {
    id: res.responseId ?? `gemini_${randomUUID()}`,
    type: "message",
    role: "assistant",
    model,
    content,
    stop_reason,
    stop_sequence: null,
    usage: {
      input_tokens: res.usageMetadata?.promptTokenCount ?? 0,
      output_tokens: res.usageMetadata?.candidatesTokenCount ?? 0,
    },
  } as unknown as BetaMessage;
}
