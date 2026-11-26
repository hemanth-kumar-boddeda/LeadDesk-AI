"use client";

import { AnimatePresence, motion } from "framer-motion";
import { DateTime } from "luxon";
import { cn } from "@/lib/utils";
import { CLINIC_TZ } from "@/lib/domain/time";
import { useDemo } from "@/lib/demo/store";
import type { TraceStatus, TraceStep } from "@/lib/demo/types";

/**
 * The agent trace as a ledger tape: one continuous spine, times in the margin, the newest
 * entry written large and older entries receding. No cards, no glow; hierarchy is size + ink.
 */

const STATUS_TEXT: Record<TraceStatus, string> = {
  running: "working",
  complete: "done",
  waiting: "waiting",
  failed: "failed",
};
const STATUS_INK: Record<TraceStatus, string> = {
  running: "text-indigo",
  complete: "text-success",
  waiting: "text-warning",
  failed: "text-danger",
};
const NODE: Record<TraceStatus, string> = {
  running: "bg-indigo",
  complete: "bg-success",
  waiting: "bg-warning",
  failed: "bg-danger",
};

const ease = [0.23, 1, 0.32, 1] as const;
const time = (iso: string) => DateTime.fromISO(iso).setZone(CLINIC_TZ).toFormat("HH:mm:ss");

function Entry({ step, latest, age }: { step: TraceStep; latest: boolean; age: number }) {
  return (
    <motion.li
      layout="position"
      initial={{ opacity: 0, y: 26, rotateX: -42, transformPerspective: 700 }}
      animate={{
        opacity: latest ? 1 : Math.max(0.32, 0.78 - age * 0.06),
        y: 0,
        rotateX: 0,
        z: latest ? 14 : 0,
      }}
      transition={{ duration: 0.28, ease }}
      data-testid="trace-step"
      data-status={step.status}
      className="grid grid-cols-[4.25rem_1.5rem_minmax(0,1fr)] items-baseline"
    >
      <time className="text-dim font-mono text-[11px] tabular-nums">{time(step.at)}</time>
      <span className="relative flex justify-center self-stretch">
        <span
          className={cn(
            "relative z-10 mt-[0.45em] rounded-full",
            NODE[step.status],
            latest ? "size-2.5" : "size-1.5",
          )}
        >
          {step.status === "running" && (
            <motion.span
              className="bg-indigo absolute inset-0 rounded-full"
              animate={{ scale: [1, 2.6], opacity: [0.6, 0] }}
              transition={{ duration: 1.2, repeat: Infinity, ease: "easeOut" }}
            />
          )}
        </span>
      </span>
      <div className={cn("min-w-0", latest ? "pb-1" : "pb-0.5")}>
        <motion.p
          initial={{ filter: "blur(6px)" }}
          animate={{ filter: "blur(0px)" }}
          transition={{ duration: 0.45, ease }}
          className={cn(
            "text-bone leading-snug text-pretty",
            latest ? "text-[24px] leading-[1.25] font-semibold tracking-[-0.015em]" : "text-[15px]",
          )}
        >
          {step.label}
        </motion.p>
        <p className="mt-0.5 flex items-center gap-2 text-[12px]">
          <span className={STATUS_INK[step.status]}>{STATUS_TEXT[step.status]}</span>
          {step.tool && <span className="text-dim font-mono text-[11px]">{step.tool}</span>}
        </p>
      </div>
    </motion.li>
  );
}

export function AgentTrace() {
  const trace = useDemo((s) => s.trace);
  const live = trace.some((t) => t.status === "running");
  const tools = new Set(trace.filter((t) => t.tool && t.status === "complete").map((t) => t.tool))
    .size;

  return (
    <section
      data-testid="zone-agent"
      className="glass relative flex min-h-0 flex-col overflow-hidden"
    >
      <header className="flex items-end justify-between gap-4 px-8 pt-7 pb-5">
        <div>
          <p className="text-dim text-[13px] font-medium">SmileCare front desk · agent</p>
          <h2 className="font-heading text-bone mt-1 text-[30px] leading-none font-semibold tracking-[-0.025em]">
            What the AI is doing
          </h2>
        </div>
        <span
          className={cn(
            "flex items-center gap-2 pb-1 text-[13px] font-medium",
            live ? "text-indigo" : "text-dim",
          )}
        >
          <span
            className={cn("size-1.5 rounded-full", live ? "bg-indigo animate-pulse" : "bg-dim/60")}
          />
          {live ? "Working" : trace.length ? "Idle" : "Listening"}
        </span>
      </header>

      <div className="relative flex min-h-0 flex-1 flex-col justify-end overflow-hidden [mask-image:linear-gradient(to_bottom,transparent,black_22%)] px-8 pb-6">
        {trace.length === 0 ? (
          <div className="m-auto max-w-sm text-center">
            <motion.div
              className="bg-indigo/70 mx-auto mb-6 h-px w-24 origin-left"
              animate={{ scaleX: [0.2, 1, 0.2] }}
              transition={{ duration: 2.4, repeat: Infinity, ease: "easeInOut" }}
            />
            <p className="text-bone/90 text-[20px] leading-tight font-medium">
              Waiting for the next patient.
            </p>
            <p className="text-dim mt-2 text-sm">Every step it takes will be written here.</p>
          </div>
        ) : (
          <ol className="relative flex flex-col gap-3.5">
            {/* the spine */}
            <span
              aria-hidden
              className="bg-line absolute top-2 bottom-2 left-[calc(4.25rem+0.75rem)] w-px"
            />
            <AnimatePresence initial={false}>
              {trace.map((step, i) => (
                <Entry
                  key={step.id}
                  step={step}
                  latest={i === trace.length - 1}
                  age={trace.length - 1 - i}
                />
              ))}
            </AnimatePresence>
          </ol>
        )}
      </div>

      <footer
        data-dim-cinematic
        className="border-line text-dim flex items-center justify-between border-t px-8 py-3 text-[12px]"
      >
        <span className="flex items-center gap-1 tabular-nums">
          <span className="relative inline-flex h-[1.2em] min-w-[1ch] overflow-hidden">
            <AnimatePresence mode="popLayout" initial={false}>
              <motion.span
                key={trace.length}
                initial={{ y: "100%", opacity: 0 }}
                animate={{ y: 0, opacity: 1 }}
                exit={{ y: "-100%", opacity: 0 }}
                transition={{ duration: 0.25, ease }}
              >
                {trace.length}
              </motion.span>
            </AnimatePresence>
          </span>
          steps · {tools} tools used
        </span>
        <span>Live calendar · real tool calls</span>
      </footer>
    </section>
  );
}
