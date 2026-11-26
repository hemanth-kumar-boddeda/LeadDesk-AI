import { ChevronLeft, ChevronRight } from "lucide-react";
import { DateTime } from "luxon";
import Link from "next/link";
import { PageHeader, Panel } from "@/components/dashboard/ui";
import { cn } from "@/lib/utils";
import type { CalendarView } from "@/lib/demo/types";
import { BUSINESS } from "@/lib/domain/business";
import { CLINIC_TZ, clinicNow, clinicTimeLabel } from "@/lib/domain/time";
import { readDb } from "@/lib/server/db";
import { calendarDayView } from "@/lib/server/snapshot";

const HOURS = Array.from({ length: 11 }, (_, i) => 10 + i); // 10 AM – 8 PM axis

function DayColumn({
  view,
  day,
  compact,
}: {
  view: CalendarView;
  day: DateTime;
  compact?: boolean;
}) {
  const open = DateTime.fromISO(view.opensAt).toMillis();
  const span = DateTime.fromISO(view.closesAt).toMillis() - open;
  const pct = (iso: string) => ((DateTime.fromISO(iso).toMillis() - open) / span) * 100;
  const closed = !BUSINESS.hours[day.weekday];
  return (
    <div className="relative h-full">
      {HOURS.map((h, i) => (
        <div
          key={h}
          className="bg-line absolute inset-x-0 h-px"
          style={{ top: `${(i / (HOURS.length - 1)) * 100}%` }}
        />
      ))}
      {closed && (
        <div className="text-dim absolute inset-0 grid place-items-center rounded-lg bg-white/[0.02] text-sm">
          Closed
        </div>
      )}
      {view.events.map((e) => (
        <div
          key={e.id}
          data-testid={e.kind === "new" ? "calendar-booking-new" : undefined}
          title={`${e.title} · ${clinicTimeLabel(e.startsAt)}–${clinicTimeLabel(e.endsAt)}`}
          className={cn(
            "absolute inset-x-1 overflow-hidden rounded-md px-2 py-1 leading-tight",
            compact ? "text-[10px]" : "text-xs",
            e.kind === "block" &&
              "text-dim border border-dashed border-white/10 bg-[repeating-linear-gradient(135deg,rgba(255,255,255,0.03)_0_6px,transparent_6px_12px)]",
            e.kind === "appointment" && "border-indigo bg-indigo/15 text-bone border-l-2",
            e.kind === "new" &&
              "border-success bg-success/25 text-bone z-10 border-l-2 shadow-[0_0_20px_rgba(34,197,94,0.25)]",
          )}
          style={{ top: `${pct(e.startsAt)}%`, height: `${pct(e.endsAt) - pct(e.startsAt)}%` }}
        >
          <span className="block truncate font-medium">{e.title}</span>
          {!compact && (
            <span className="block font-mono text-[10px] opacity-70">
              {clinicTimeLabel(e.startsAt)} – {clinicTimeLabel(e.endsAt)}
            </span>
          )}
        </div>
      ))}
    </div>
  );
}

export default async function CalendarPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string; date?: string }>;
}) {
  const sp = await searchParams;
  const view = sp.view === "week" ? "week" : "day";
  const now = clinicNow();
  const parsed = sp.date ? DateTime.fromISO(sp.date, { zone: CLINIC_TZ }) : null;
  const date = (parsed?.isValid ? parsed : now.plus({ days: 1 })).startOf("day");
  const days =
    view === "day"
      ? [date]
      : Array.from({ length: 7 }, (_, i) => date.startOf("week").plus({ days: i }));
  const db = await readDb();
  const views = await Promise.all(days.map((d) => calendarDayView(db, d, now)));
  const step = view === "day" ? { days: 1 } : { weeks: 1 };
  const href = (d: DateTime, v = view) => `/dashboard/calendar?view=${v}&date=${d.toISODate()}`;
  const mode = views[0]?.mode === "google" ? "Google Calendar" : "Demo Calendar";
  const bookings = views.reduce((n, v) => n + v.events.filter((e) => e.kind !== "block").length, 0);
  const tab = (v: "day" | "week") =>
    cn(
      "rounded-md px-3 py-1.5 text-sm",
      view === v ? "bg-elevated text-bone ring-1 ring-line" : "text-dim hover:text-bone",
    );

  return (
    <>
      <PageHeader
        title="Calendar"
        subtitle={`${mode} · ${bookings} appointment${bookings === 1 ? "" : "s"} · green = booked by LeadDesk AI`}
        actions={
          <div className="flex items-center gap-3">
            <div className="border-line flex rounded-lg border p-0.5">
              <Link href={href(date, "day")} className={tab("day")}>
                Day
              </Link>
              <Link href={href(date, "week")} className={tab("week")}>
                Week
              </Link>
            </div>
            <div className="flex items-center gap-1">
              <Link
                href={href(date.minus(step))}
                aria-label="Previous"
                className="border-line text-dim hover:text-bone grid size-9 place-items-center rounded-lg border"
              >
                <ChevronLeft className="size-4" />
              </Link>
              <Link
                href={href(now.plus({ days: 1 }).startOf("day"))}
                className="border-line text-dim hover:text-bone rounded-lg border px-3 py-1.5 text-sm"
              >
                Tomorrow
              </Link>
              <Link
                href={href(date.plus(step))}
                aria-label="Next"
                className="border-line text-dim hover:text-bone grid size-9 place-items-center rounded-lg border"
              >
                <ChevronRight className="size-4" />
              </Link>
            </div>
          </div>
        }
      />
      <Panel className="p-4">
        <div
          className={cn(
            "grid gap-2",
            view === "day"
              ? "grid-cols-[3.5rem_minmax(0,1fr)]"
              : "grid-cols-[3.5rem_repeat(7,minmax(0,1fr))]",
          )}
        >
          <div />
          {days.map((d, i) => (
            <div key={i} className="pb-2 text-center">
              <p
                className={cn(
                  "text-sm",
                  d.hasSame(now.plus({ days: 1 }), "day") ? "text-indigo" : "text-bone",
                )}
              >
                {d.toFormat(view === "day" ? "cccc, d LLLL" : "ccc d")}
              </p>
            </div>
          ))}
          <div className="relative h-[34rem]">
            {HOURS.map((h, i) => (
              <span
                key={h}
                className="text-dim absolute right-1 -translate-y-1/2 font-mono text-[10px]"
                style={{ top: `${(i / (HOURS.length - 1)) * 100}%` }}
              >
                {DateTime.fromObject({ hour: h }).toFormat("h a")}
              </span>
            ))}
          </div>
          {days.map((d, i) => (
            <div key={i} className="h-[34rem]" data-testid="calendar-day">
              <DayColumn view={views[i]!} day={d} compact={view === "week"} />
            </div>
          ))}
        </div>
      </Panel>
    </>
  );
}
