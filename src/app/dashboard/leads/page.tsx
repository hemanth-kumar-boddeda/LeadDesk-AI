import Link from "next/link";
import {
  CHANNEL_LABEL,
  MoodLine,
  ChannelTag,
  Empty,
  PageHeader,
  Panel,
  STATUS_LABEL,
  StatusPill,
  ago,
  when,
} from "@/components/dashboard/ui";
import type { LeadStatus } from "@/lib/domain/leads";
import type { Channel } from "@/lib/server/db";
import { readDb } from "@/lib/server/db";
import { leadRows } from "@/lib/server/dashboard";

const STATUSES = Object.keys(STATUS_LABEL) as LeadStatus[];
const CHANNELS = Object.keys(CHANNEL_LABEL) as Channel[];

export default async function LeadsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; channel?: string }>;
}) {
  const sp = await searchParams;
  const status = STATUSES.includes(sp.status as LeadStatus) ? (sp.status as LeadStatus) : undefined;
  const channel = CHANNELS.includes(sp.channel as Channel) ? (sp.channel as Channel) : undefined;
  const db = await readDb();
  const rows = leadRows(db, { status, channel });
  const select = "h-9 rounded-lg border border-line bg-elevated px-3 text-sm text-bone";

  return (
    <>
      <PageHeader
        title="Leads"
        subtitle={`${rows.length} of ${db.leads.length} leads`}
        actions={
          <form className="flex items-center gap-2" method="get" data-testid="lead-filters">
            <select
              name="status"
              defaultValue={status ?? ""}
              aria-label="Filter by status"
              className={select}
            >
              <option value="">All statuses</option>
              {STATUSES.map((s) => (
                <option key={s} value={s}>
                  {STATUS_LABEL[s]}
                </option>
              ))}
            </select>
            <select
              name="channel"
              defaultValue={channel ?? ""}
              aria-label="Filter by channel"
              className={select}
            >
              <option value="">All channels</option>
              {CHANNELS.map((c) => (
                <option key={c} value={c}>
                  {CHANNEL_LABEL[c]}
                </option>
              ))}
            </select>
            <button className="bg-indigo h-9 rounded-lg px-4 text-sm text-white">Apply</button>
            {(status || channel) && (
              <Link href="/dashboard/leads" className="text-dim hover:text-bone text-sm">
                Clear
              </Link>
            )}
          </form>
        }
      />
      <Panel className="overflow-hidden">
        {rows.length === 0 ? (
          <Empty>No leads match these filters.</Empty>
        ) : (
          <table className="w-full text-left text-sm" data-testid="leads-table">
            <thead className="border-line text-dim border-b font-mono text-[11px] tracking-widest uppercase">
              <tr>
                {[
                  "Customer",
                  "Channel",
                  "Service",
                  "Status",
                  "Mood",
                  "Appointment",
                  "Last message",
                ].map((h) => (
                  <th key={h} className="px-4 py-3 font-normal">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-line hover:bg-elevated/50 border-b last:border-0">
                  <td className="px-4 py-3">
                    <Link
                      href={`/dashboard/inbox?lead=${r.id}`}
                      className="text-bone hover:underline"
                    >
                      {r.name ?? "Unknown customer"}
                    </Link>
                    <p className="text-dim font-mono text-[11px]">{r.phone ?? r.id}</p>
                  </td>
                  <td className="px-4 py-3">
                    <ChannelTag channel={r.channel} />
                  </td>
                  <td className="text-bone px-4 py-3">{r.service ?? "—"}</td>
                  <td className="px-4 py-3">
                    <StatusPill status={r.status} />
                  </td>
                  <td className="px-4 py-3">
                    <MoodLine start={r.moodStart} mood={r.mood} concerns={r.concerns} />
                  </td>
                  <td className="text-bone px-4 py-3 whitespace-nowrap">
                    {r.appointmentAt ? when(r.appointmentAt) : "—"}
                  </td>
                  <td className="max-w-[22rem] px-4 py-3">
                    <p className="text-dim truncate">{r.lastMessage?.text ?? "—"}</p>
                    <p className="text-dim font-mono text-[11px]">{ago(r.updatedAt)}</p>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
    </>
  );
}
