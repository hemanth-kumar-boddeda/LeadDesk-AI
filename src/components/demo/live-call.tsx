"use client";

import { AnimatePresence, motion } from "framer-motion";
import { Mic, MicOff, PhoneCall, PhoneOff, Volume2, VolumeX } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { detectLang, type Lang } from "@/lib/demo/lang";
import {
  startLive,
  type LiveHandle,
  type ToolCall,
  type ToolResponse,
} from "@/lib/demo/live-engine";
import { useDemo, useDemoStore } from "@/lib/demo/store";
import { ring } from "@/lib/demo/voice";
import type { AgentEvent } from "@/lib/server/agent";
import { ClassicCallPanel } from "./call-panel";
import type { OrbState } from "./orb";
import { VoiceOrb } from "./voice-orb";

type CallState = "idle" | "connecting" | "live" | "ended";
type Phase = "listening" | "hearing" | "speaking" | "thinking";

const CALLER_NUMBER = "+91 98765 43210";
const LANG_LABEL: Record<Lang, string> = { en: "English", te: "తెలుగు", hi: "हिन्दी" };
const ease = [0.23, 1, 0.32, 1] as const;
const pad = (n: number) => String(n).padStart(2, "0");
const fmt = (s: number) => `${pad(Math.floor(s / 60))}:${pad(s % 60)}`;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function post<T>(
  url: string,
  body?: unknown,
): Promise<{ ok: boolean; status: number; data: T }> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { ok: res.ok, status: res.status, data: (await res.json().catch(() => ({}))) as T };
}

function CallButton({
  label,
  onClick,
  active,
  children,
  testId,
}: {
  label: string;
  onClick: () => void;
  active?: boolean;
  children: React.ReactNode;
  testId?: string;
}) {
  return (
    <button
      onClick={onClick}
      aria-label={label}
      aria-pressed={active}
      data-testid={testId}
      className={cn(
        "flex flex-col items-center gap-1.5 text-[11.5px] transition-transform duration-150 active:scale-[0.96]",
        active ? "text-white" : "text-dim",
      )}
    >
      <span
        className={cn(
          "grid size-[52px] place-items-center rounded-full border transition-colors duration-200",
          active
            ? "border-white bg-white text-black"
            : "border-white/10 bg-white/[0.07] text-white hover:bg-white/[0.12]",
        )}
      >
        {children}
      </span>
      {label}
    </button>
  );
}

/** A real-time call with Priya: you speak, she answers straight away, and you can talk over her. */
function LiveCall({ onFallback }: { onFallback: () => void }) {
  const store = useDemoStore();
  const leadStatus = useDemo((s) => s.lead.status);

  const [state, setState] = useState<CallState>("idle");
  const [phase, setPhase] = useState<Phase>("listening");
  const [seconds, setSeconds] = useState(0);
  const [muted, setMuted] = useState(false);
  const [speakerOn, setSpeakerOn] = useState(true);
  const [lang, setLang] = useState<Lang>("en");
  const [error, setError] = useState<string | null>(null);
  const [callerText, setCallerText] = useState("");
  const [priyaText, setPriyaText] = useState("");

  const handle = useRef<LiveHandle | null>(null);
  const leadId = useRef<string | null>(null);
  const toolBusy = useRef(0);
  const live = state === "live";

  // ---- apply what the tools did (trace steps, openings, calendar, lead) to the dashboard panels
  const applyEvent = useCallback(
    (e: AgentEvent) => {
      const st = store.getState();
      switch (e.type) {
        case "lead":
          st.patch({ leadId: e.leadId, lead: e.lead });
          break;
        case "trace":
          st.upsertTrace(e.step);
          break;
        case "availability":
          st.patch({ availability: e.availability });
          break;
        case "calendar":
          st.patch({ calendar: e.calendar });
          break;
        case "notice":
          st.pushNotice(e.notice);
          if (e.notice.tone === "success") st.patch({ celebrateAt: Date.now() });
          break;
        case "message":
          st.addMessage(e.message);
          break;
      }
    },
    [store],
  );

  /** Plays the events back a beat apart so the log reads like live work. Never blocks the voice. */
  const playEvents = useCallback(
    async (events: AgentEvent[]) => {
      for (const e of events) {
        applyEvent(e);
        if (e.type === "trace" && e.step.status !== "running") await sleep(170);
      }
    },
    [applyEvent],
  );

  const addLine = useCallback(
    (role: "customer" | "ai", text: string) => {
      store
        .getState()
        .addMessage({ id: crypto.randomUUID(), role, text, at: new Date().toISOString() });
      if (leadId.current) void post("/api/live/message", { leadId: leadId.current, role, text });
    },
    [store],
  );

  const runTools = useCallback(
    async (calls: ToolCall[]): Promise<ToolResponse[]> => {
      toolBusy.current += 1;
      try {
        return await Promise.all(
          calls.map(async (c) => {
            const r = await post<{ response?: Record<string, unknown>; events?: AgentEvent[] }>(
              "/api/live/tool",
              {
                leadId: leadId.current,
                name: c.name,
                args: c.args,
              },
            );
            if (!r.ok || !r.data.response) {
              return {
                id: c.id,
                name: c.name,
                response: {
                  error: "unavailable",
                  message: "That check isn't available right now.",
                },
              };
            }
            void playEvents(r.data.events ?? []);
            return { id: c.id, name: c.name, response: r.data.response };
          }),
        );
      } finally {
        toolBusy.current -= 1;
      }
    },
    [playEvents],
  );

  const endCall = useCallback(() => {
    handle.current?.stop();
    handle.current = null;
    setState((s) => (s === "live" || s === "connecting" ? "ended" : s));
  }, []);

  const start = async () => {
    setError(null);
    setCallerText("");
    setPriyaText("");
    setSeconds(0);
    setMuted(false);
    setLang("en");
    setState("connecting");
    const st = store.getState();
    st.patch({
      channel: "phone",
      messages: [],
      trace: [],
      notices: [],
      lead: { status: "new" },
      availability: { slots: [], state: "idle" },
      celebrateAt: undefined,
    });

    // Ring while the server prepares the call: it makes the lead and the locked voice token.
    const [session] = await Promise.all([
      post<{ leadId?: string; token?: string; model?: string; message?: string }>(
        "/api/live/session",
      ),
      ring(2),
    ]);
    if (!session.ok || !session.data.token || !session.data.leadId || !session.data.model) {
      setState("idle");
      setError(session.data.message ?? "Live voice isn't available right now.");
      return;
    }
    leadId.current = session.data.leadId;
    st.patch({ leadId: session.data.leadId, lead: { id: session.data.leadId, status: "new" } });

    try {
      handle.current = await startLive({
        token: session.data.token,
        model: session.data.model,
        handlers: {
          onUser: (text, final) => {
            setCallerText(text);
            if (final) {
              setLang(detectLang(text));
              addLine("customer", text);
            }
          },
          onAi: (text, final) => {
            setPriyaText(text);
            if (final) addLine("ai", text);
          },
          onToolCalls: runTools,
          onClose: () => {
            handle.current = null;
            setState((s) => (s === "live" ? "ended" : s));
          },
          onError: (m) => setError(m),
        },
      });
      setState("live");
    } catch (e) {
      handle.current?.stop();
      handle.current = null;
      setState("idle");
      const msg = (e as Error).message;
      setError(
        msg === "not-allowed"
          ? "The microphone is blocked. Allow it in your browser's address bar and try again."
          : "Couldn't connect to the live voice service. You can try again, or use the standard call.",
      );
    }
  };

  // ---- timer and the orb's phase (what is happening on the line right now)
  useEffect(() => {
    if (!live) return;
    const id = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, [live]);

  useEffect(() => {
    if (!live) return;
    const id = setInterval(() => {
      const h = handle.current;
      if (!h) return;
      const mic = h.micLevels();
      const loud = mic.reduce((m, v) => Math.max(m, v), 0) > 0.35;
      setPhase(
        h.isSpeaking()
          ? "speaking"
          : toolBusy.current > 0
            ? "thinking"
            : loud
              ? "hearing"
              : "listening",
      );
    }, 120);
    return () => clearInterval(id);
  }, [live]);

  useEffect(() => () => handle.current?.stop(), []);

  const getLevels = useCallback(() => {
    const h = handle.current;
    if (!h) return null;
    return h.isSpeaking() ? h.outLevels() : h.micLevels();
  }, []);

  const orbState: OrbState = !live
    ? state === "connecting"
      ? "listening"
      : "idle"
    : phase === "speaking"
      ? "speaking"
      : phase === "thinking"
        ? "thinking"
        : "listening";
  const status =
    state === "ended"
      ? `Call ended${leadStatus === "booked" ? " · appointment booked" : ""}`
      : muted
        ? "You're on mute"
        : phase === "speaking"
          ? "Priya is speaking"
          : phase === "thinking"
            ? "Checking the calendar…"
            : phase === "hearing"
              ? "Listening…"
              : "Go ahead, I'm listening";
  const ORB = "clamp(150px, 27dvh, 240px)";

  return (
    <div
      className="relative flex min-h-0 flex-1 flex-col overflow-hidden bg-gradient-to-b from-[#0d1226] via-[#0a0f20] to-[#070a18]"
      data-channel="phone"
    >
      <header className="relative flex items-center justify-between gap-3 px-5 pt-5">
        <div className="min-w-0">
          <p className="text-bone truncate text-[17px] font-semibold">
            {live || state === "ended"
              ? "Active call"
              : state === "connecting"
                ? "Calling…"
                : "Voice call"}
            <span className="text-dim font-normal"> • {CALLER_NUMBER}</span>
          </p>
          <p className="text-dim text-[12.5px]">Priya · SmileCare Dental</p>
        </div>
        {(live || state === "ended") && (
          <div className="flex items-center gap-2.5">
            <AnimatePresence mode="wait">
              <motion.span
                key={lang}
                data-testid="call-lang"
                initial={{ opacity: 0, y: 6, scale: 0.95 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.2, ease }}
                className="text-bone rounded-full border border-white/10 bg-white/[0.06] px-2.5 py-1 text-[12px] font-medium"
              >
                {LANG_LABEL[lang]}
              </motion.span>
            </AnimatePresence>
            <span className="text-bone font-mono text-[16px] tabular-nums" data-testid="call-timer">
              {fmt(seconds)}
            </span>
          </div>
        )}
      </header>

      <div
        className="relative flex min-h-0 flex-1 flex-col items-center px-5 pt-2 pb-3"
        data-testid="call-panel"
        data-state={state}
      >
        <AnimatePresence mode="wait">
          {(state === "idle" || state === "connecting") && (
            <motion.div
              key="pre"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.3, ease }}
              className="m-auto flex flex-col items-center gap-5 text-center"
            >
              <VoiceOrb size={ORB} state={orbState} />
              {state === "connecting" ? (
                <motion.p
                  className="text-bone text-[19px] font-medium"
                  animate={{ opacity: [1, 0.5, 1] }}
                  transition={{ duration: 1.3, repeat: Infinity }}
                >
                  Connecting you to Priya…
                </motion.p>
              ) : (
                <>
                  <div>
                    <p className="text-bone text-[19px] font-medium">Call the clinic</p>
                    <p className="text-dim mx-auto mt-1 max-w-[18rem] text-[14px] text-pretty">
                      Talk to Priya like a normal phone call. She answers straight away, and you can
                      interrupt her.
                    </p>
                  </div>
                  <div className="flex items-center gap-2" aria-label="Languages understood">
                    {(["en", "te", "hi"] as Lang[]).map((l, i) => (
                      <motion.span
                        key={l}
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ delay: 0.15 + i * 0.07, duration: 0.3, ease }}
                        className="text-dim rounded-full border border-white/10 bg-white/[0.04] px-3 py-1 text-[13px]"
                      >
                        {LANG_LABEL[l]}
                      </motion.span>
                    ))}
                  </div>
                  <button
                    onClick={() => void start()}
                    data-testid="start-call"
                    className="bg-indigo flex items-center gap-2 rounded-full px-6 py-3 text-[15px] font-medium text-white shadow-[0_12px_30px_-10px_rgba(61,123,255,0.8)] transition-transform duration-150 active:scale-[0.97]"
                  >
                    <PhoneCall className="size-4" /> Start call
                  </button>
                  <p className="text-dim/70 -mt-2 text-[11.5px]">
                    Use headphones for the best result.
                  </p>
                  {error && (
                    <div className="max-w-[19rem]" data-testid="call-error">
                      <p className="text-warning text-[12.5px] text-pretty">{error}</p>
                      <button
                        onClick={onFallback}
                        className="text-indigo mt-1 text-[12.5px] underline underline-offset-2"
                      >
                        Use the standard call instead
                      </button>
                    </div>
                  )}
                </>
              )}
            </motion.div>
          )}

          {(live || state === "ended") && (
            <motion.div
              key="live"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.25, ease }}
              className="flex min-h-0 w-full flex-1 flex-col items-center"
            >
              <AnimatePresence mode="wait">
                <motion.p
                  key={status}
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.18 }}
                  className="text-indigo text-[13px] font-medium"
                  data-testid="call-status"
                >
                  {status}
                </motion.p>
              </AnimatePresence>
              <div className="my-auto flex min-h-0 flex-col items-center gap-5 py-2">
                <VoiceOrb size={ORB} state={orbState} getLevels={getLevels} />
                <div
                  className="flex max-w-[22rem] flex-col items-center gap-2.5 text-center"
                  data-testid="call-captions"
                >
                  {callerText && (
                    <p
                      className="text-indigo text-[14px] text-pretty"
                      data-testid="call-caller-caption"
                    >
                      “{callerText}”
                    </p>
                  )}
                  {priyaText && (
                    <p
                      className="text-bone text-[19px] leading-[1.4] font-medium text-balance"
                      data-testid="call-ai-caption"
                    >
                      {priyaText}
                    </p>
                  )}
                </div>
              </div>
              {error && <p className="text-warning pb-1 text-center text-xs">{error}</p>}
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {(live || state === "ended") && (
        <footer className="flex items-start justify-center gap-6 pt-2 pb-5" data-dim-cinematic>
          {state === "ended" ? (
            <button
              onClick={() => setState("idle")}
              className="text-bone rounded-full border border-white/10 bg-white/[0.06] px-6 py-2.5 text-[14px] font-medium"
            >
              New call
            </button>
          ) : (
            <>
              <CallButton
                label="Mute"
                active={muted}
                testId="mute"
                onClick={() => {
                  setMuted(!muted);
                  handle.current?.setMuted(!muted);
                }}
              >
                {muted ? <MicOff className="size-5" /> : <Mic className="size-5" />}
              </CallButton>
              <CallButton
                label="Speaker"
                active={speakerOn}
                testId="speaker"
                onClick={() => {
                  setSpeakerOn(!speakerOn);
                  handle.current?.setSpeaker(!speakerOn);
                }}
              >
                {speakerOn ? <Volume2 className="size-5" /> : <VolumeX className="size-5" />}
              </CallButton>
              <div className="relative flex flex-col items-center gap-1.5 text-[11.5px] text-[#ff6b6b]">
                <motion.span
                  aria-hidden
                  className="absolute top-0 size-[52px] rounded-full bg-[#ff3b30]/50 blur-md"
                  animate={{ opacity: [0.5, 0.9, 0.5], scale: [1, 1.12, 1] }}
                  transition={{ duration: 2.2, repeat: Infinity, ease: "easeInOut" }}
                />
                <button
                  onClick={endCall}
                  aria-label="End call"
                  data-testid="end-call"
                  className="relative grid size-[52px] place-items-center rounded-full bg-[#ff3b30] text-white shadow-[0_10px_30px_-6px_rgba(255,59,48,0.8)] transition-transform duration-150 active:scale-[0.94]"
                >
                  <PhoneOff className="size-5" />
                </button>
                End call
              </div>
            </>
          )}
        </footer>
      )}
    </div>
  );
}

/** Live voice by default; the older record-and-reply call stays as a fallback if live voice is unavailable. */
export function CallPanel() {
  const [classic, setClassic] = useState(false);
  return classic ? <ClassicCallPanel /> : <LiveCall onFallback={() => setClassic(true)} />;
}
