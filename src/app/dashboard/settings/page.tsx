import { DateTime } from "luxon";
import type { ReactNode } from "react";
import { AutoReplyToggle, CalendarConnection } from "@/components/dashboard/settings-controls";
import { PageHeader, Panel } from "@/components/dashboard/ui";
import { BUSINESS } from "@/lib/domain/business";
import { calendarMode } from "@/lib/server/calendar";
import { readDb } from "@/lib/server/db";
import { connectionInfo } from "@/lib/server/google";

const BANNERS: Record<string, [string, string]> = {
  connected: [
    "Google Calendar connected. New bookings now create real events.",
    "border-success/40 bg-success/10 text-success",
  ],
  denied: [
    "Google access was not granted. LeadDesk keeps using the Demo Calendar.",
    "border-warning/40 bg-warning/10 text-warning",
  ],
  error: [
    "Connecting Google Calendar failed. Check the server log and try again.",
    "border-danger/40 bg-danger/10 text-danger",
  ],
  not_configured: [
    "Google Calendar is not configured on this server.",
    "border-warning/40 bg-warning/10 text-warning",
  ],
};

function Section({
  title,
  children,
  testId,
}: {
  title: string;
  children: ReactNode;
  testId?: string;
}) {
  return (
    <Panel className="p-5">
      <h2 className="font-heading text-bone mb-4 text-2xl" data-testid={testId}>
        {title}
      </h2>
      {children}
    </Panel>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="border-line grid grid-cols-[10rem_minmax(0,1fr)] gap-4 border-b py-2.5 text-sm last:border-0">
      <span className="text-dim">{label}</span>
      <span className="text-bone">{children}</span>
    </div>
  );
}

const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const t = (hhmm: string) => DateTime.fromFormat(hhmm, "HH:mm").toFormat("h:mm a");

export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ calendar?: string }>;
}) {
  const { calendar } = await searchParams;
  const db = await readDb();
  const info = await connectionInfo();
  const mode = await calendarMode(db);
  const lastSyncError = db.appointments.findLast((a) => a.googleSyncError)?.googleSyncError;
  const banner = calendar ? BANNERS[calendar] : undefined;

  return (
    <>
      <PageHeader
        title="Settings"
        subtitle="Clinic details the AI front desk uses when it answers patients."
      />
      {banner && (
        <p className={`mb-5 rounded-xl border px-4 py-3 text-sm ${banner[1]}`}>{banner[0]}</p>
      )}
      <div className="grid gap-5 xl:grid-cols-2">
        <Section title="Google Calendar" testId="settings-calendar">
          <Field label="Status">
            <span data-testid="calendar-status">
              {info.connected
                ? `Connected · using ${mode === "google" ? "Google Calendar" : "Demo Calendar"}`
                : info.configured
                  ? "Not connected"
                  : "Not configured"}
            </span>
          </Field>
          <Field label="Calendar">
            {info.connected ? info.calendarId : "Demo Calendar (local)"}
          </Field>
          {lastSyncError && <Field label="Last sync error">{lastSyncError}</Field>}
          <div className="pt-4">
            <CalendarConnection
              configured={info.configured}
              connected={info.connected}
              mode={mode}
            />
          </div>
        </Section>

        <Section title="AI front desk">
          <Field label="Auto-reply">
            <span className="flex items-center gap-3">
              <AutoReplyToggle on={db.settings.aiAutoReply} />
              {db.settings.aiAutoReply
                ? "On: the AI answers new messages"
                : "Off: messages wait for the team"}
            </span>
          </Field>
          <Field label="Booking buffer">{BUSINESS.bufferMin} minutes between appointments</Field>
          <Field label="Slot grid">Every {BUSINESS.slotGridMin} minutes</Field>
        </Section>

        <Section title="Business profile">
          <Field label="Name">{BUSINESS.name}</Field>
          <Field label="Location">{BUSINESS.location}</Field>
          <Field label="Phone">{BUSINESS.phone}</Field>
          <Field label="Timezone">{BUSINESS.timezone}</Field>
        </Section>

        <Section title="Working hours">
          {DAYS.map((d, i) => {
            const h = BUSINESS.hours[i + 1];
            return (
              <Field key={d} label={d}>
                {h ? `${t(h.open)} – ${t(h.close)}` : <span className="text-dim">Closed</span>}
              </Field>
            );
          })}
        </Section>

        <Section title="FAQs">
          {BUSINESS.faqs.map((f) => (
            <div key={f.q} className="border-line border-b py-2.5 text-sm last:border-0">
              <p className="text-bone">{f.q}</p>
              <p className="text-dim">{f.a}</p>
            </div>
          ))}
        </Section>

        <Section title="Cancellation policy">
          <p className="text-bone text-sm">{BUSINESS.cancellationPolicy}</p>
        </Section>
      </div>
    </>
  );
}
