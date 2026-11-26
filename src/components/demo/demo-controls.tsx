"use client";

import { AnimatePresence, motion } from "framer-motion";
import {
  Clapperboard,
  Eraser,
  MessageSquarePlus,
  RotateCcw,
  SlidersHorizontal,
  UserRound,
  Volume2,
  Bot,
  CalendarDays,
  X,
} from "lucide-react";
import { useEffect, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { disableSound, enableSound } from "@/lib/demo/sound";
import { SCENARIOS, type Scenario } from "@/lib/demo/script";
import { useDemo } from "@/lib/demo/store";
import { useAgent } from "@/lib/demo/use-agent";

function Row({
  icon,
  label,
  hint,
  children,
}: {
  icon: ReactNode;
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex items-center gap-3 py-2">
      <span className="text-dim">{icon}</span>
      <div className="min-w-0 flex-1">
        <p className="text-bone text-sm">{label}</p>
        {hint && <p className="text-dim text-xs">{hint}</p>}
      </div>
      {children}
    </div>
  );
}

function Toggle({
  on,
  onChange,
  label,
  disabled,
}: {
  on: boolean;
  onChange: (v: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      style={{ width: 44, height: 24 }}
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className={cn(
        "relative shrink-0 rounded-full transition-colors disabled:opacity-40",
        on ? "bg-indigo" : "bg-white/15",
      )}
    >
      <motion.span
        layout
        className={cn("absolute top-1 size-4 rounded-full bg-white", on ? "right-1" : "left-1")}
      />
    </button>
  );
}

function Action({
  onClick,
  children,
  disabled,
  testId,
}: {
  onClick: () => void;
  children: ReactNode;
  disabled?: boolean;
  testId?: string;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      data-testid={testId}
      className="border-line bg-panel text-bone hover:border-indigo/50 rounded-lg border px-3 py-1.5 text-sm disabled:opacity-40"
    >
      {children}
    </button>
  );
}

export function DemoControls() {
  const open = useDemo((s) => s.controlsOpen);
  const busy = useDemo((s) => s.busy);
  const scenario = useDemo((s) => s.scenario);
  const messages = useDemo((s) => s.messages.length);
  const sound = useDemo((s) => s.sound);
  const cinematic = useDemo((s) => s.cinematic);
  const aiAutoReply = useDemo((s) => s.aiAutoReply);
  const takeover = useDemo((s) => s.ownerTakeover);
  const calendarMode = useDemo((s) => s.calendar.mode);
  const googleAvailable = useDemo((s) => s.googleAvailable);
  const patch = useDemo((s) => s.patch);
  const agent = useAgent();

  const setSound = async (on: boolean) => {
    if (on) await enableSound();
    else disableSound();
    patch({ sound: on });
  };

  // Keyboard: D = drawer, C = cinematic, S = simulate next customer line. Ignored while typing.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const el = e.target as HTMLElement;
      if (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable) return;
      const k = e.key.toLowerCase();
      if (k === "d") patch({ controlsOpen: !open });
      if (k === "c") patch({ cinematic: !cinematic });
      if (k === "s") void agent.simulate();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, cinematic, patch, agent]);

  return (
    <>
      <AnimatePresence>
        {!open && !cinematic && (
          <motion.button
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => patch({ controlsOpen: true })}
            data-testid="open-demo-controls"
            className="border-line bg-elevated/90 text-dim hover:text-bone fixed bottom-5 left-1/2 z-40 flex -translate-x-1/2 items-center gap-2 rounded-full border px-4 py-2 font-mono text-[11px] tracking-widest uppercase backdrop-blur"
          >
            <SlidersHorizontal className="size-3.5" /> Demo controls · D
          </motion.button>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {open && (
          <motion.aside
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 24 }}
            transition={{ type: "spring", stiffness: 360, damping: 32 }}
            data-testid="demo-controls"
            className="border-line bg-elevated/95 fixed bottom-4 left-4 z-50 max-h-[calc(100dvh-2rem)] w-[min(26rem,calc(100vw-2rem))] overflow-y-auto rounded-2xl border p-4 shadow-2xl backdrop-blur"
          >
            <div className="mb-2 flex items-center justify-between">
              <h3 className="font-heading text-bone text-xl">Demo Controls</h3>
              <button
                onClick={() => patch({ controlsOpen: false })}
                aria-label="Hide demo controls"
                className="text-dim hover:text-bone"
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="mb-2 flex flex-wrap gap-2">
              <Action onClick={() => void agent.simulate()} disabled={busy} testId="simulate">
                <span className="flex items-center gap-1.5">
                  <MessageSquarePlus className="size-3.5" /> Simulate customer message
                </span>
              </Action>
              <Action onClick={() => void agent.reset()} disabled={busy} testId="reset-demo">
                <span className="flex items-center gap-1.5">
                  <RotateCcw className="size-3.5" /> Reset demo
                </span>
              </Action>
              <Action onClick={agent.clear} disabled={busy}>
                <span className="flex items-center gap-1.5">
                  <Eraser className="size-3.5" /> Clear conversation
                </span>
              </Action>
            </div>

            <div
              className="mb-2 flex items-center gap-2"
              role="radiogroup"
              aria-label="Customer script"
            >
              <span className="text-dim text-xs">Script</span>
              {(Object.keys(SCENARIOS) as Scenario[]).map((k) => (
                <button
                  key={k}
                  role="radio"
                  aria-checked={scenario === k}
                  data-testid={`scenario-${k}`}
                  disabled={busy || messages > 0}
                  title={messages > 0 ? "Clear the conversation to switch scripts" : undefined}
                  onClick={() => patch({ scenario: k })}
                  className={cn(
                    "rounded-lg px-2.5 py-1 text-xs disabled:opacity-50",
                    scenario === k
                      ? "bg-indigo text-white"
                      : "border-line text-dim hover:text-bone border",
                  )}
                >
                  {SCENARIOS[k].label}
                </button>
              ))}
            </div>

            <div className="divide-line divide-y">
              <Row
                icon={<Bot className="size-4" />}
                label="AI auto-reply"
                hint="Off: messages queue for the team"
              >
                <Toggle
                  label="AI auto-reply"
                  on={aiAutoReply}
                  onChange={(v) => void agent.setAutoReply(v)}
                />
              </Row>
              <Row
                icon={<UserRound className="size-4" />}
                label="Owner takeover"
                hint="Team handles this chat; AI stays silent"
              >
                <Toggle
                  label="Owner takeover"
                  on={takeover}
                  onChange={(v) => void agent.setTakeover(v)}
                />
              </Row>
              <Row icon={<Volume2 className="size-4" />} label="Sound" hint="UI cues and room tone">
                <Toggle label="Sound" on={sound} onChange={(v) => void setSound(v)} />
              </Row>
              <Row
                icon={<CalendarDays className="size-4" />}
                label="Demo calendar mode"
                hint={
                  googleAvailable
                    ? "Off: use the connected Google Calendar"
                    : "Google Calendar not connected"
                }
              >
                <Toggle
                  label="Demo calendar mode"
                  on={calendarMode === "demo"}
                  disabled={!googleAvailable}
                  onChange={(v) => void agent.setCalendarMode(v ? "demo" : "google")}
                />
              </Row>
              <Row
                icon={<Clapperboard className="size-4" />}
                label="Cinematic mode"
                hint="Bigger type, focus on the agent · C"
              >
                <Toggle
                  label="Cinematic mode"
                  on={cinematic}
                  onChange={(v) => patch({ cinematic: v, controlsOpen: v ? false : open })}
                />
              </Row>
            </div>
            <p className="text-dim mt-2 font-mono text-[10px]">
              Keys: D drawer · C cinematic · S next customer line
            </p>
          </motion.aside>
        )}
      </AnimatePresence>
    </>
  );
}
