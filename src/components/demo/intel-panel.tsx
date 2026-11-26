"use client";

import { AnimatePresence, motion } from "framer-motion";
import { Check } from "lucide-react";
import { DateTime } from "luxon";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { clinicTimeLabel } from "@/lib/domain/time";
import { CONCERN_LABEL, MOOD_LABEL, type Mood } from "@/lib/domain/leads";
import { useDemo } from "@/lib/demo/store";
import { useTilt } from "@/lib/demo/tilt";
import { CHANNEL_NAME, type CalendarEvent, type LeadStatus, type LeadView } from "@/lib/demo/types";

/**
 * Booking intelligence as the front desk's paperwork: the patient card, today's openings
 * written as big numerals, and the appointment book's day sheet. Sections are divided by
 * hairline rules instead of boxed cards.
 */

const ease = [0.23, 1, 0.32, 1] as const;

function Section({
  title,
  aside,
  children,
  className,
  testId,
}: {
  title: string;
  aside?: ReactNode;
  children: ReactNode;
  className?: string;
  testId?: string;
}) {
  const tilt = useTilt(4, 16);
  return (
    <motion.section
      data-testid={testId}
      style={tilt.style}
      {...tilt.handlers}
      className={cn("glass px-6 py-5", className)}
    >
      <div className="mb-3 flex items-baseline justify-between gap-3">
        <h3 className="text-dim text-[13px] font-medium">{title}</h3>
        {aside}
      </div>
      {children}
    </motion.section>
  );
}

function State({
  tone,
  children,
  pulse,
}: {
  tone: "dim" | "success" | "warning" | "indigo";
  children: ReactNode;
  pulse?: boolean;
}) {
  const ink = {
    dim: "text-dim",
    success: "text-success",
    warning: "text-warning",
    indigo: "text-indigo",
  }[tone];
  const dot = {
    dim: "bg-dim/60",
    success: "bg-success",
    warning: "bg-warning",
    indigo: "bg-indigo",
  }[tone];
  return (
    <span
      className={cn("flex items-center gap-1.5 text-[12px] font-medium whitespace-nowrap", ink)}
    >
      <span className={cn("size-1.5 rounded-full", dot, pulse && "animate-pulse")} />
      {children}
    </span>
  );
}

/* ---------- patient ---------- */

const PIPELINE: { id: LeadStatus; label: string }[] = [
  { id: "new", label: "New" },
  { id: "qualified", label: "Qualified" },
  { id: "booked", label: "Booked" },
];

function Pipeline({ status }: { status: LeadStatus }) {
  if (status === "needs_human") {
    return (
      <p
        data-testid="lead-status"
        data-status={status}
        className="text-danger text-[15px] font-medium"
      >
        Needs a human · AI paused
      </p>
    );
  }
  const idx = PIPELINE.findIndex((p) => p.id === status);
  return (
    <div data-testid="lead-status" data-status={status}>
      <div className="flex justify-between text-[15px]">
        {PIPELINE.map((p, i) => (
          <span
            key={p.id}
            className={cn(
              "transition-colors duration-300",
              i === idx &&
                (p.id === "booked" ? "text-success font-semibold" : "text-bone font-semibold"),
              i < idx && "text-success/80",
              i > idx && "text-dim/60",
            )}
          >
            {p.label}
          </span>
        ))}
      </div>
      <div className="bg-line relative mt-2 h-[2px] overflow-hidden rounded-full">
        <motion.div
          className={cn(
            "absolute inset-y-0 left-0 rounded-full",
            status === "booked" ? "bg-success" : "bg-bone/70",
          )}
          initial={false}
          animate={{ width: `${8 + (idx / (PIPELINE.length - 1)) * 92}%` }}
          transition={{ duration: 0.5, ease }}
        />
      </div>
    </div>
  );
}

const MOOD_INK: Record<Mood, string> = {
  negative: "text-danger",
  hesitant: "text-warning",
  neutral: "text-dim",
  positive: "text-success",
};

function MoodLine({ lead }: { lead: LeadView }) {
  if (!lead.mood) return null;
  const changed = lead.moodStart && lead.moodStart !== lead.mood;
  return (
    <motion.p
      initial={{ opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25, ease }}
      data-testid="lead-mood"
      className="mt-3 text-[14px]"
    >
      <span className="text-dim">Mood </span>
      {changed && (
        <>
          <span className={MOOD_INK[lead.moodStart!]}>{MOOD_LABEL[lead.moodStart!]}</span>
          <span className="text-dim"> → </span>
        </>
      )}
      <AnimatePresence mode="wait">
        <motion.span
          key={lead.mood}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          className={cn("font-medium", MOOD_INK[lead.mood])}
        >
          {MOOD_LABEL[lead.mood]}
        </motion.span>
      </AnimatePresence>
      {lead.concerns?.length ? (
        <span className="text-dim">
          {" "}
          · worried about {lead.concerns.map((c) => CONCERN_LABEL[c].toLowerCase()).join(" and ")}
        </span>
      ) : null}
    </motion.p>
  );
}

function Detail({ label, value, mono }: { label: string; value?: string; mono?: boolean }) {
  return (
    <div className="min-w-0">
      <dt className="text-dim text-[12px]">{label}</dt>
      <AnimatePresence mode="wait">
        <motion.dd
          key={value ?? "—"}
          initial={{ opacity: 0, y: 3 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2, ease }}
          className={cn(
            "truncate text-[15px]",
            value ? "text-bone" : "text-dim/40",
            mono && "font-mono text-[14px] tabular-nums",
          )}
        >
          {value ?? "—"}
        </motion.dd>
      </AnimatePresence>
    </div>
  );
}

function PatientCard() {
  const lead = useDemo((s) => s.lead);
  const channel = useDemo((s) => s.channel);
  return (
    <Section
      title="Patient"
      testId="lead-card"
      aside={<span className="text-dim font-mono text-[11px]">{lead.id ?? "—"}</span>}
    >
      <AnimatePresence mode="wait">
        <motion.p
          key={lead.name ?? "unknown"}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3, ease }}
          className={cn(
            "text-[26px] leading-none font-semibold tracking-[-0.02em]",
            lead.name ? "text-bone" : "text-dim/50",
          )}
        >
          {lead.name ?? "New enquiry"}
        </motion.p>
      </AnimatePresence>
      <dl className="mt-4 grid grid-cols-3 gap-x-4 gap-y-3">
        <Detail label="Mobile" value={lead.phone} mono />
        <Detail label="Channel" value={CHANNEL_NAME[channel]} />
        <Detail label="Urgency" value={lead.urgency} />
        <Detail label="Service" value={lead.service} />
        <Detail label="Intent" value={lead.intent} />
      </dl>
      <MoodLine lead={lead} />
      <div className="mt-4">
        <Pipeline status={lead.status} />
      </div>
    </Section>
  );
}

/* ---------- openings ---------- */

function Openings() {
  const a = useDemo((s) => s.availability);
  const state =
    a.state === "checking" ? (
      <State tone="indigo" pulse>
        Checking the calendar
      </State>
    ) : a.state === "awaiting" ? (
      <State tone="warning">Waiting for the patient</State>
    ) : a.state === "selected" ? (
      <State tone="indigo">Slot chosen</State>
    ) : a.state === "confirmed" ? (
      <State tone="success">Slot confirmed</State>
    ) : (
      <State tone="success" pulse>
        Real-time availability
      </State>
    );

  return (
    <Section
      title={
        a.dateLabel
          ? `Openings · ${a.dateLabel}${a.durationMin ? ` · ${a.durationMin} min` : ""}`
          : "Openings"
      }
      aside={state}
      testId="availability-card"
    >
      <div className="flex min-h-[2.75rem] flex-wrap items-center gap-2.5">
        {a.state === "checking" &&
          [0, 1].map((i) => (
            <span
              key={i}
              className="shimmer h-[44px] w-[108px] rounded-full"
              style={{ animationDelay: `${i * 0.15}s` }}
            />
          ))}
        {a.state === "none" && <p className="text-dim text-[15px]">No openings that day.</p>}
        {a.state === "idle" && a.slots.length === 0 && (
          <p className="text-dim/70 text-[15px]">Times appear once a patient asks.</p>
        )}
        {a.slots.map((s, i) => {
          const picked = a.selected === s.startsAt;
          const [hm, ap] = s.label.split(" ");
          return (
            <motion.span
              key={s.startsAt}
              data-testid="slot"
              data-selected={picked}
              initial={{ opacity: 0, y: 14, rotateX: -55, transformPerspective: 600 }}
              animate={{ opacity: a.selected && !picked ? 0.3 : 1, y: 0, rotateX: 0 }}
              transition={{ delay: i * 0.1, duration: 0.45, ease }}
              className={cn(
                "relative flex items-center gap-1.5 rounded-full border px-5 py-2.5 transition-colors duration-200",
                picked
                  ? "border-success/60 bg-success/15 text-success"
                  : "text-bone border-white/10 bg-white/[0.05]",
              )}
            >
              <span className="text-[20px] leading-none font-semibold tabular-nums">{hm}</span>
              <span className="text-[14px] font-medium">{ap}</span>
              {picked && (
                <>
                  <motion.span
                    initial={{ opacity: 0, scale: 0.95 }}
                    animate={{ opacity: 1, scale: 1 }}
                    className="self-center"
                  >
                    <Check className="size-5" strokeWidth={2.5} />
                  </motion.span>
                </>
              )}
            </motion.span>
          );
        })}
      </div>
    </Section>
  );
}

/* ---------- day sheet ---------- */

function DaySheet() {
  const cal = useDemo((s) => s.calendar);
  const open = DateTime.fromISO(cal.opensAt).toMillis();
  const span = DateTime.fromISO(cal.closesAt).toMillis() - open;
  const pct = (iso: string) => ((DateTime.fromISO(iso).toMillis() - open) / span) * 100;
  const hours = Array.from({ length: Math.round(span / 3_600_000) + 1 }, (_, i) =>
    DateTime.fromMillis(open + i * 3_600_000),
  );
  const fresh = cal.events.find((e) => e.kind === "new");
  const booked = cal.events.filter((e) => e.kind !== "block").length;

  return (
    <Section
      title="Appointment book"
      testId="calendar-card"
      className="flex min-h-0 flex-1 flex-col"
      aside={
        <span className="text-dim text-[12px]">
          {cal.dayLabel} · {booked} booked · {cal.mode === "google" ? "Google" : "Demo"} calendar
        </span>
      }
    >
      <div className="relative min-h-0 flex-1">
        {hours.map((h, i) => (
          <div
            key={i}
            className="absolute inset-x-0 flex items-center gap-3"
            style={{ top: `${(i / (hours.length - 1)) * 100}%` }}
          >
            <span className="text-dim/70 w-9 -translate-y-1/2 text-right font-mono text-[10px] tabular-nums">
              {h.setZone("Asia/Kolkata").toFormat("h a").toLowerCase()}
            </span>
            <span className="bg-line h-px flex-1 -translate-y-1/2" />
          </div>
        ))}
        <div className="absolute inset-y-0 right-0 left-12">
          {cal.events.map((e) => (
            <BookEntry
              key={e.id}
              e={e}
              top={pct(e.startsAt)}
              height={pct(e.endsAt) - pct(e.startsAt)}
            />
          ))}
        </div>
      </div>

      <AnimatePresence>
        {fresh && (
          <motion.div
            key={fresh.id}
            data-testid="calendar-new-event"
            initial={{ opacity: 0, y: 8, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: 0.35, ease }}
            className="border-success/35 bg-success/[0.07] mt-4 flex items-center justify-between gap-4 rounded-lg border px-4 py-3"
          >
            <div className="min-w-0">
              <p className="text-bone truncate text-[16px] font-medium">{fresh.title}</p>
              <p className="text-dim font-mono text-[12px] tabular-nums">
                {clinicTimeLabel(fresh.startsAt)} – {clinicTimeLabel(fresh.endsAt)}
              </p>
            </div>
            {/* the stamp */}
            <motion.span
              initial={{ opacity: 0, scale: 1.3, rotate: -14 }}
              animate={{ opacity: 1, scale: 1, rotate: -6 }}
              transition={{ delay: 0.2, duration: 0.3, ease }}
              className="border-success text-success flex items-center gap-1 rounded-[4px] border-2 px-2 py-0.5 text-[11px] font-semibold tracking-[0.12em] uppercase"
            >
              <svg
                viewBox="0 0 16 16"
                className="size-3"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.6"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden
              >
                <motion.path
                  d="M3 8.5 6.5 12 13 4.5"
                  initial={{ pathLength: 0 }}
                  animate={{ pathLength: 1 }}
                  transition={{ delay: 0.4, duration: 0.4, ease }}
                />
              </svg>
              Confirmed
            </motion.span>
          </motion.div>
        )}
      </AnimatePresence>
    </Section>
  );
}

function BookEntry({ e, top, height }: { e: CalendarEvent; top: number; height: number }) {
  const isNew = e.kind === "new";
  return (
    <motion.div
      initial={isNew ? { opacity: 0, scale: 0.97 } : false}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: 0.3, ease }}
      className={cn(
        "absolute inset-x-0 flex items-center overflow-hidden rounded-[3px] pl-2.5 text-[11px] leading-none",
        e.kind === "block" &&
          "text-dim/50 bg-[repeating-linear-gradient(135deg,rgba(255,255,255,0.025)_0_5px,transparent_5px_10px)]",
        e.kind === "appointment" && "text-bone/75 border-bone/30 border-l-2 bg-white/[0.035]",
        isNew && "text-bone border-success bg-success/20 z-10 border-l-2 font-medium",
      )}
      style={{ top: `${top}%`, height: `${height}%` }}
      title={e.title}
    >
      {isNew && (
        <span
          aria-hidden
          className="pointer-events-none absolute inset-y-0 w-1/3 bg-gradient-to-r from-transparent via-white/30 to-transparent"
          style={{ animation: "sheen 1.3s ease-out 0.25s 2 both" }}
        />
      )}
      {isNew && (
        <motion.span
          className="ring-success pointer-events-none absolute inset-0 rounded-[3px] ring-1"
          animate={{ opacity: [0.9, 0] }}
          transition={{ duration: 1.4, repeat: 2 }}
        />
      )}
      <span className="truncate">{e.title}</span>
    </motion.div>
  );
}

export function IntelPanel() {
  const celebrateAt = useDemo((s) => s.celebrateAt);
  return (
    <section
      data-testid="zone-intel"
      className="relative flex min-h-0 flex-col gap-4 overflow-hidden rounded-[28px]"
    >
      <AnimatePresence>
        {celebrateAt && (
          <motion.div
            key={celebrateAt}
            aria-hidden
            className="pointer-events-none absolute inset-0 z-20"
            initial={{ opacity: 0 }}
            animate={{ opacity: [0, 1, 0] }}
            transition={{ duration: 1.4, ease: "easeOut" }}
            style={{
              boxShadow:
                "inset 0 0 80px rgba(34,197,94,0.16), inset 0 0 0 1px rgba(34,197,94,0.45)",
            }}
          >
            {[0, 1].map((i) => (
              <motion.span
                key={i}
                className="border-success/60 absolute top-[62%] left-1/2 size-24 -translate-x-1/2 -translate-y-1/2 rounded-full border"
                initial={{ scale: 0.2, opacity: 0.7 }}
                animate={{ scale: 9, opacity: 0 }}
                transition={{ duration: 1.6, delay: i * 0.25, ease: "easeOut" }}
              />
            ))}
          </motion.div>
        )}
      </AnimatePresence>
      <PatientCard />
      <Openings />
      <DaySheet />
    </section>
  );
}
