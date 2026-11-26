import "server-only";
import { GoogleGenAI, Modality, type LiveConnectConfig } from "@google/genai";
import type { BetaToolUseBlock } from "@anthropic-ai/sdk/resources/beta/messages/messages";
import { CLINIC_TZ, clinicNow, toUtcIso } from "@/lib/domain/time";
import { executeWithTrace, intentLabel, Tracer, type AgentEvent } from "./agent";
import { createLead, newId, readDb, withDb } from "./db";
import { LIVE_CALL_RULES, PERSONA_PROMPT, PHONE_STYLE } from "./persona";
import { toolDefinitions } from "./tools";

/**
 * Real-time voice calls over the Gemini Live API. The browser talks to Gemini directly with a
 * one-use, short-lived token whose instructions, voice and tools are locked on the server, so
 * the API key and the prompt never reach the client. Tool calls come back to our own endpoint.
 */

export const LIVE_MODEL = process.env.GEMINI_LIVE_MODEL || "gemini-3.8-live";
const LIVE_VOICE = process.env.GEMINI_LIVE_VOICE || "Sulafat"; // a warm female voice

const apiKey = () => process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;

export class LiveError extends Error {
  constructor(
    message: string,
    readonly status = 502,
  ) {
    super(message);
  }
}

function liveConfig(leadId: string): LiveConnectConfig {
  const today = clinicNow().setZone(CLINIC_TZ);
  const context = `Conversation context: today is ${today.toFormat("cccc, d LLLL yyyy")} and tomorrow is ${today.plus({ days: 1 }).toFormat("cccc, d LLLL yyyy")} (clinic time, ${CLINIC_TZ}). The current lead id is ${leadId}.`;
  return {
    responseModalities: [Modality.AUDIO],
    speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: LIVE_VOICE } } },
    systemInstruction: [PERSONA_PROMPT, context, PHONE_STYLE, LIVE_CALL_RULES].join("\n\n"),
    inputAudioTranscription: {},
    outputAudioTranscription: {},
    tools: [
      {
        functionDeclarations: toolDefinitions().map((t) => ({
          name: t.name,
          description: t.description,
          parametersJsonSchema: t.input_schema,
        })),
      },
    ],
  };
}

/** Creates the lead for this call and a locked one-use token the browser connects with. */
export async function createLiveSession(): Promise<{
  leadId: string;
  token: string;
  model: string;
}> {
  const key = apiKey();
  if (!key)
    throw new LiveError("No Gemini key is set. Add GEMINI_API_KEY to .env.local and restart.", 503);
  const lead = await withDb((db) => createLead(db, clinicNow(), "phone").id);
  const ai = new GoogleGenAI({ apiKey: key, httpOptions: { apiVersion: "v1alpha" } });
  try {
    const token = await ai.authTokens.create({
      config: {
        uses: 1,
        expireTime: new Date(Date.now() + 30 * 60_000).toISOString(),
        newSessionExpireTime: new Date(Date.now() + 2 * 60_000).toISOString(),
        liveConnectConstraints: { model: LIVE_MODEL, config: liveConfig(lead) },
        httpOptions: { apiVersion: "v1alpha" },
      },
    });
    if (!token.name) throw new Error("no token returned");
    return { leadId: lead, token: token.name, model: LIVE_MODEL };
  } catch (e) {
    console.error("[live] token", e);
    throw new LiveError("Could not start a live call right now.", 502);
  }
}

export interface LiveToolOutcome {
  response: Record<string, unknown>;
  events: AgentEvent[];
}

/**
 * Runs one tool the voice model asked for, exactly as the text agent would, and returns the
 * result for the model plus the UI events (trace steps, availability, calendar, lead) to play back.
 */
export async function runLiveTool(
  leadId: string,
  name: string,
  args: unknown,
): Promise<LiveToolOutcome> {
  const db = await readDb();
  const lead = db.leads.find((l) => l.id === leadId);
  if (!lead) throw new LiveError("Unknown call.", 404);

  const trace = lead.trace ?? [];
  let availability = lead.availability;
  const events: AgentEvent[] = [];
  const emit = (e: AgentEvent) => events.push(e);
  const t = new Tracer(trace, emit, false);
  const turn = newId().slice(0, 8);

  if (trace.length === 0) await t.step(`${turn}-in`, "Incoming enquiry received", "complete");
  if (!trace.some((s) => s.label.startsWith("Detected intent"))) {
    await t.step(`${turn}-intent`, intentLabel([name]), "complete");
  }

  const use = { id: `live_${turn}`, name, input: args ?? {} } as BetaToolUseBlock;
  const outcome = await executeWithTrace(
    use,
    leadId,
    t,
    emit,
    turn,
    (a) => (availability = a),
    () => availability,
  );

  await withDb((d) => {
    const l = d.leads.find((x) => x.id === leadId);
    if (!l) return;
    l.trace = trace;
    l.availability = availability;
  });
  return {
    response: outcome.ok
      ? outcome.data
      : { error: outcome.error, message: outcome.message, ...outcome.data },
    events,
  };
}

/** Saves one finished line of the call, so the dashboard inbox shows the conversation. */
export async function saveLiveMessage(leadId: string, role: "customer" | "ai", text: string) {
  return withDb((db) => {
    const lead = db.leads.find((l) => l.id === leadId);
    if (!lead) throw new LiveError("Unknown call.", 404);
    const at = toUtcIso(clinicNow());
    const message = { id: newId(), role, text: text.trim().slice(0, 1000), at };
    lead.messages.push(message);
    lead.updatedAt = at;
    return message;
  });
}
