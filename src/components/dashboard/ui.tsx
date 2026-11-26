import type { ReactNode } from "react";
import { DateTime } from "luxon";
import { cn } from "@/lib/utils";
import { CLINIC_TZ } from "@/lib/domain/time";
import {
  CONCERN_LABEL,
  MOOD_LABEL,
  type Concern,
  type LeadStatus,
  type Mood,
} from "@/lib/domain/leads";

export const STATUS_LABEL: Record<LeadStatus, string> = {
  new: "New",
  qualified: "Qualified",
  booked: "Booked",
  needs_human: "Needs Human",
};
const STATUS_TONE: Record<LeadStatus, string> = {
  new: "border-indigo/40 text-indigo",
  qualified: "border-warning/40 text-warning",
  booked: "border-success/40 text-success",
  needs_human: "border-danger/50 bg-danger/10 text-danger",
};

export function StatusPill({ status }: { status: LeadStatus }) {
  return (
    <span
      className={cn(
        "inline-flex rounded-full border px-2.5 py-0.5 text-xs whitespace-nowrap",
        STATUS_TONE[status],
      )}
    >
      {STATUS_LABEL[status]}
    </span>
  );
}

export const CHANNEL_LABEL = {
  website: "Website",
  whatsapp: "WhatsApp",
  instagram: "Instagram",
  phone: "Phone call",
} as const;

export function ChannelTag({ channel }: { channel: keyof typeof CHANNEL_LABEL }) {
  return (
    <span className="text-dim font-mono text-[11px] tracking-wide uppercase">
      {CHANNEL_LABEL[channel]}
    </span>
  );
}

/** "Fri 27 Nov, 4:30 PM" in clinic time. */
export const when = (iso: string) =>
  DateTime.fromISO(iso).setZone(CLINIC_TZ).toFormat("ccc d LLL, h:mm a");
export const ago = (iso: string) => DateTime.fromISO(iso).toRelative({ style: "short" }) ?? "";

export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
}) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="font-heading text-bone text-4xl">{title}</h1>
        {subtitle && <p className="text-dim mt-1 text-sm">{subtitle}</p>}
      </div>
      {actions}
    </header>
  );
}

export function Panel({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("glass", className)}>{children}</div>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="text-dim px-6 py-12 text-center text-sm">{children}</p>;
}

const MOOD_TONE: Record<Mood, string> = {
  negative: "text-danger",
  hesitant: "text-warning",
  neutral: "text-dim",
  positive: "text-success",
};

/** "Hesitant → Positive · Price, Anxiety"; renders nothing until a mood is recorded. */
export function MoodLine({
  start,
  mood,
  concerns,
}: {
  start?: Mood | null;
  mood?: Mood | null;
  concerns?: Concern[];
}) {
  if (!mood) return <span className="text-dim">—</span>;
  return (
    <span className="text-sm whitespace-nowrap">
      {start && start !== mood && (
        <>
          <span className={MOOD_TONE[start]}>{MOOD_LABEL[start]}</span>
          <span className="text-dim"> → </span>
        </>
      )}
      <span className={MOOD_TONE[mood]}>{MOOD_LABEL[mood]}</span>
      {concerns && concerns.length > 0 && (
        <span className="text-dim"> · {concerns.map((c) => CONCERN_LABEL[c]).join(", ")}</span>
      )}
    </span>
  );
}
