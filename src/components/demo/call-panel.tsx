"use client";

import { AnimatePresence, motion } from "framer-motion";
import { Mic, MicOff, PhoneCall, PhoneOff, Volume2, VolumeX } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { detectLang, LANG_TAG, type Lang } from "@/lib/demo/lang";
import { useDemo, useDemoStore } from "@/lib/demo/store";
import { useAgent } from "@/lib/demo/use-agent";
import {
  canListen,
  canRecord,
  canSpeak,
  listenOnce,
  prepareSpeech,
  recordUtterance,
  ring,
  stopSpeaking,
  transcribeAudio,
  warmSpeech,
  warmVoices,
  type VoiceRole,
} from "@/lib/demo/voice";
import { VoiceOrb } from "./voice-orb";
import type { OrbState } from "./orb";

type CallState = "idle" | "ringing" | "live" | "ended";
type Speaker = VoiceRole | "listening" | "thinking" | null;

const CALLER_NUMBER = "+91 98765 43210";
const LANG_LABEL: Record<Lang, string> = { en: "English", te: "తెలుగు", hi: "हिन्दी" };

// The greeting tells the caller up front that they are speaking with an AI.
const GREETING = "Hi, this is Priya from SmileCare Dental! How can I help you today?";

// Spoken while a tool runs, so the pause sounds like a receptionist checking rather than lag.
const FILLERS: Record<Lang, Record<string, string>> = {
  en: {
    check_availability: "Sure, give me a second, let me check the calendar.",
    create_booking: "Lovely, I'm booking that for you now.",
  },
  te: {
    check_availability: "సరే, ఒక్క నిమిషం, క్యాలెండర్ చూస్తాను.",
    create_booking: "సరే, ఇప్పుడే బుక్ చేస్తున్నాను.",
  },
  hi: {
    check_availability: "ज़रूर, एक सेकंड, मैं कैलेंडर देखती हूँ।",
    create_booking: "ठीक है, अभी आपके लिए बुक कर रही हूँ।",
  },
};

const ease = [0.23, 1, 0.32, 1] as const;
const pad = (n: number) => String(n).padStart(2, "0");
const fmt = (s: number) => `${pad(Math.floor(s / 60))}:${pad(s % 60)}`;

/** Words fade in one after another, timed to roughly match speech: live captions. */
function LiveCaption({ id, text }: { id: string; text: string }) {
  const words = text.split(/\s+/);
  // each word appears when it would be spoken: ~15 characters a second, from when the audio starts
  let chars = 0;
  const delays = words.map((w) => {
    const d = chars / 15;
    chars += w.length + 1;
    return d;
  });
  return (
    <p
      className="text-bone text-[19px] leading-[1.4] font-medium text-balance"
      data-testid="call-ai-caption"
    >
      {words.map((w, i) => (
        <motion.span
          key={`${id}-${i}`}
          className="inline-block"
          initial={{ opacity: 0, y: 6, filter: "blur(3px)" }}
          animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
          transition={{ delay: delays[i], duration: 0.28, ease }}
        >
          {i === 0 ? "“" : ""}
          {w}
          {i === words.length - 1 ? "”" : "\u00a0"}
        </motion.span>
      ))}
    </p>
  );
}

function CallButton({
  label,
  onClick,
  active,
  disabled,
  children,
  testId,
}: {
  label: string;
  onClick: () => void;
  active?: boolean;
  disabled?: boolean;
  children: React.ReactNode;
  testId?: string;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      aria-pressed={active}
      data-testid={testId}
      className={cn(
        "flex flex-col items-center gap-1.5 text-[11.5px] transition-transform duration-150 active:scale-[0.96] disabled:opacity-40",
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

export function ClassicCallPanel() {
  const store = useDemoStore();
  const agent = useAgent();
  const messages = useDemo((s) => s.messages);
  const trace = useDemo((s) => s.trace);
  const busy = useDemo((s) => s.busy);
  const leadStatus = useDemo((s) => s.lead.status);

  const [state, setState] = useState<CallState>("idle");
  const [speaker, setSpeaker] = useState<Speaker>(null);
  const [hearing, setHearing] = useState(false);
  const [interim, setInterim] = useState("");
  const [micOn, setMicOn] = useState(true);
  const [speakerOn, setSpeakerOn] = useState(true);
  const [support, setSupport] = useState({ record: false, listen: false });
  const [seconds, setSeconds] = useState(0);
  const [micError, setMicError] = useState<string | null>(null);
  // The call follows whatever language the caller last used.
  const [lang, setLang] = useState<Lang>("en");
  // Captions follow the audio: a line appears when it starts being spoken, not when it arrives.
  const [shown, setShown] = useState<{
    ai?: { id: string; text: string };
    caller?: { id: string; text: string };
  }>({});

  const live = state === "live";
  const queue = useRef(Promise.resolve());
  const pending = useRef(0);
  const seen = useRef(new Set<string>());
  const heardFromMic = useRef<string | null>(null);
  // caller lines already spoken by a demo button, so the arriving message isn't spoken twice
  const spokenByCall = useRef(new Set<string>());
  const listener = useRef<{ cancel: () => void } | null>(null);
  const liveRef = useRef(false);
  liveRef.current = live;
  const speakerOnRef = useRef(true);
  speakerOnRef.current = speakerOn;
  // live voice energy (0..1) from the caller's mic, fed to the 3D orb's shader
  const levelRef = useRef(0);

  useEffect(() => {
    setSupport({ record: canRecord(), listen: canListen() });
    if (canSpeak()) warmVoices();
  }, []);

  // Generate the greeting ahead of time so the call opens without a silent pause.
  useEffect(() => {
    const t = setTimeout(() => {
      // just the greeting: the free voice tier allows very few requests a day
      void warmSpeech([{ text: GREETING, role: "receptionist" }]);
    }, 1500);
    return () => clearTimeout(t);
  }, []);

  useEffect(() => {
    if (!live) return;
    const id = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, [live]);

  const stopListening = useCallback(() => {
    listener.current?.cancel();
    listener.current = null;
    levelRef.current = 0;
    setInterim("");
  }, []);

  /** Speech plays strictly in order; the mic is closed while anyone is talking. */
  const say = useCallback(
    (text: string, role: VoiceRole, captionId?: string): Promise<void> => {
      stopListening();
      pending.current += 1;
      // With the speaker off, captions still run at a natural pace but nothing is fetched or played.
      const speech = speakerOnRef.current
        ? prepareSpeech(text, role, LANG_TAG[detectLang(text)])
        : null;
      const reveal = () => {
        if (!captionId) return;
        const line = { id: captionId, text };
        setShown((s) => (role === "receptionist" ? { ...s, ai: line } : { ...s, caller: line }));
      };
      const done = queue.current.then(async () => {
        if (liveRef.current) {
          setSpeaker(role);
          if (speech) await speech.play(reveal);
          else {
            reveal();
            await new Promise((r) => setTimeout(r, Math.min(600 + text.length * 45, 4000)));
          }
        }
        pending.current -= 1;
        setSpeaker(null);
      });
      queue.current = done;
      return done;
    },
    [stopListening],
  );

  // New chat messages become speech: AI replies in the receptionist voice, scripted caller lines in the caller voice.
  useEffect(() => {
    if (!live) return;
    for (const m of messages) {
      if (seen.current.has(m.id)) continue;
      seen.current.add(m.id);
      if (m.role === "customer") setLang(detectLang(m.text));
      if (m.role === "ai") void say(m.text, "receptionist", m.id);
      else if (m.role === "customer") {
        const line = { id: m.id, text: m.text };
        if (spokenByCall.current.delete(m.text)) setShown((s) => ({ ...s, caller: line }));
        // heard from the real mic: already spoken by the person, just caption it
        else if (m.text === heardFromMic.current) setShown((s) => ({ ...s, caller: line }));
        else void say(m.text, "caller", m.id);
      }
    }
  }, [messages, live, say]);

  const filled = useRef(new Set<string>());
  useEffect(() => {
    if (!live) return;
    const step = trace.at(-1);
    const filler = step?.tool ? FILLERS[lang][step.tool] : undefined;
    if (step?.status === "running" && filler && !filled.current.has(step.id)) {
      filled.current.add(step.id);
      void say(filler, "receptionist", `filler-${step.id}`);
    }
  }, [trace, live, say, lang]);

  // Open the mic whenever the line is quiet: nobody speaking, nothing queued, agent idle.
  useEffect(() => {
    if (
      !live ||
      !micOn ||
      busy ||
      hearing ||
      speaker !== null ||
      pending.current > 0 ||
      listener.current
    )
      return;
    if (!support.record && !support.listen) return;

    const fail = (e: Error) => {
      listener.current = null;
      setSpeaker(null);
      setHearing(false);
      setMicError(
        e.message === "not-allowed"
          ? "Microphone blocked. Allow it in the browser, or use the demo voice buttons."
          : `Mic error: ${e.message}`,
      );
      setMicOn(false);
    };
    const send = (text: string) => {
      if (text && liveRef.current) {
        heardFromMic.current = text;
        void agent.send(text);
      }
    };

    if (support.record) {
      // Gemini transcribes whatever language is spoken, so no language has to be chosen up front.
      const r = recordUtterance((rms) => {
        levelRef.current = Math.min(rms * 9, 1);
      });
      listener.current = { cancel: r.cancel };
      setSpeaker("listening");
      r.result
        .then(async (blob) => {
          listener.current = null;
          levelRef.current = 0;
          if (!blob || !liveRef.current) return setSpeaker(null);
          setHearing(true);
          setSpeaker("thinking");
          try {
            const text = await transcribeAudio(blob);
            setHearing(false);
            setSpeaker(null);
            setMicError(null);
            send(text);
          } catch {
            setHearing(false);
            setSpeaker(null);
            setMicError("Couldn't catch that. Please say it again.");
          }
        })
        .catch(fail);
      return;
    }

    // Fallback: the browser's own recogniser, which needs one language, so use the one heard last.
    const l = listenOnce(setInterim, LANG_TAG[lang]);
    listener.current = { cancel: l.stop };
    setSpeaker("listening");
    l.result
      .then((text) => {
        listener.current = null;
        setInterim("");
        setSpeaker(null);
        send(text);
      })
      .catch(fail);
  }, [live, micOn, busy, hearing, speaker, support, agent, lang]);

  useEffect(() => {
    if (busy && live && speaker === null) setSpeaker("thinking");
    if (!busy && !hearing && speaker === "thinking") setSpeaker(null);
  }, [busy, hearing, live, speaker]);

  const start = async () => {
    store.getState().patch({ channel: "phone" });
    seen.current = new Set(store.getState().messages.map((m) => m.id));
    setSeconds(0);
    setLang("en");
    setShown({});
    setState("ringing");
    await ring(2);
    setState("live");
    liveRef.current = true;
    // The greeting is spoken and captioned locally; the agent is told it already happened.
    store.getState().addMessage({
      id: `greet-${Date.now()}`,
      role: "ai",
      text: GREETING,
      at: new Date().toISOString(),
    });
  };

  const hangUp = () => {
    liveRef.current = false;
    stopListening();
    stopSpeaking();
    pending.current = 0;
    queue.current = Promise.resolve();
    setSpeaker(null);
    setHearing(false);
    setState("ended");
  };

  useEffect(
    () => () => {
      listener.current?.cancel();
      stopSpeaking();
    },
    [],
  );

  const toggleMic = () => {
    if (micOn) stopListening();
    setMicOn(!micOn);
    setMicError(null);
  };
  const toggleSpeaker = () => {
    if (speakerOn) stopSpeaking();
    setSpeakerOn(!speakerOn);
  };

  const lastAi = shown.ai;
  const lastCaller = shown.caller;
  const orbState: OrbState =
    state !== "live"
      ? "idle"
      : speaker === "receptionist"
        ? "speaking"
        : speaker === "thinking"
          ? "thinking"
          : speaker === "listening" || speaker === "caller"
            ? "listening"
            : "idle";
  const status =
    state === "ended"
      ? `Call ended${leadStatus === "booked" ? " · appointment booked" : ""}`
      : speaker === "receptionist"
        ? "Speaking…"
        : speaker === "caller"
          ? "Caller is speaking"
          : speaker === "listening"
            ? "Go ahead, I'm listening"
            : speaker === "thinking"
              ? hearing
                ? "Understanding you…"
                : "Checking the calendar…"
              : micOn && (support.record || support.listen)
                ? "Connected"
                : "Mic off · use the demo voice buttons";
  const ORB = "clamp(120px, 23dvh, 200px)";

  return (
    <div
      className="relative flex min-h-0 flex-1 flex-col overflow-hidden bg-gradient-to-b from-[#0d1226] via-[#0a0f20] to-[#070a18]"
      data-channel="phone"
    >
      {/* call header: caller, status, live timer */}
      <header className="relative flex items-center justify-between gap-3 px-5 pt-5">
        <div className="min-w-0">
          <p className="text-bone truncate text-[17px] font-semibold">
            {state === "live" || state === "ended"
              ? "Active call"
              : state === "ringing"
                ? "Incoming call"
                : "Voice call"}
            <span className="text-dim font-normal"> • {CALLER_NUMBER}</span>
          </p>
          <p className="text-dim text-[12.5px]">SmileCare Dental</p>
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
          {state === "idle" && (
            <motion.div
              key="idle"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.3, ease }}
              className="m-auto flex flex-col items-center gap-5 text-center"
            >
              <VoiceOrb size={ORB} />
              <div>
                <p className="text-bone text-[19px] font-medium">Call the clinic</p>
                <p className="text-dim mx-auto mt-1 max-w-[18rem] text-[14px] text-pretty">
                  Priya checks the live calendar and books you in, right on the call.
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
              <p className="text-dim/80 -mt-2 text-[12px]">
                Speak in any one. It answers in the same language.
              </p>
              <button
                onClick={() => void start()}
                data-testid="start-call"
                className="bg-indigo flex items-center gap-2 rounded-full px-6 py-3 text-[15px] font-medium text-white shadow-[0_12px_30px_-10px_rgba(61,123,255,0.8)] transition-transform duration-150 active:scale-[0.97]"
              >
                <PhoneCall className="size-4" /> Simulate incoming call
              </button>
            </motion.div>
          )}

          {state === "ringing" && (
            <motion.div
              key="ring"
              initial={{ opacity: 0, scale: 0.97 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.25, ease }}
              className="m-auto flex flex-col items-center gap-6"
            >
              <div className="relative grid place-items-center" style={{ width: ORB, height: ORB }}>
                {[0, 1, 2].map((i) => (
                  <motion.span
                    key={i}
                    className="border-indigo/50 absolute inset-0 rounded-full border"
                    animate={{ scale: [1, 1.6], opacity: [0.7, 0] }}
                    transition={{
                      duration: 1.3,
                      repeat: Infinity,
                      delay: i * 0.43,
                      ease: "easeOut",
                    }}
                  />
                ))}
                <VoiceOrb size={ORB} state="listening" />
              </div>
              <motion.p
                className="text-bone text-[19px] font-medium"
                animate={{ opacity: [1, 0.55, 1] }}
                transition={{ duration: 1.3, repeat: Infinity }}
              >
                Incoming call…
              </motion.p>
            </motion.div>
          )}

          {(state === "live" || state === "ended") && (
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
                <VoiceOrb size={ORB} state={orbState} />
                <div
                  className="flex max-w-[22rem] flex-col items-center gap-2.5 text-center"
                  data-testid="call-captions"
                >
                  <AnimatePresence mode="wait">
                    {(interim || lastCaller) && (
                      <motion.p
                        key={interim ? "interim" : lastCaller!.id}
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0 }}
                        className={cn(
                          "text-[14px] text-pretty",
                          interim ? "text-dim italic" : "text-indigo",
                        )}
                        data-testid="call-caller-caption"
                      >
                        {interim || `“${lastCaller!.text}”`}
                      </motion.p>
                    )}
                  </AnimatePresence>
                  {lastAi && <LiveCaption key={lastAi.id} id={lastAi.id} text={lastAi.text} />}
                </div>
              </div>
              {micError && <p className="text-warning pb-1 text-center text-xs">{micError}</p>}
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {state !== "idle" && state !== "ringing" && (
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
                active={!micOn}
                onClick={toggleMic}
                disabled={!support.record && !support.listen}
                testId="mute"
              >
                {micOn ? <Mic className="size-5" /> : <MicOff className="size-5" />}
              </CallButton>
              <CallButton
                label="Speaker"
                active={speakerOn}
                onClick={toggleSpeaker}
                testId="speaker"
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
                  onClick={hangUp}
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
