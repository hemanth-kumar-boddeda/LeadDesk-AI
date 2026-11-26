import { AlertTriangle } from "lucide-react";
import Link from "next/link";
import { OwnerConsole } from "@/components/dashboard/owner-console";
import {
  ago,
  ChannelTag,
  Empty,
  PageHeader,
  Panel,
  StatusPill,
  when,
  MoodLine,
} from "@/components/dashboard/ui";
import { cn } from "@/lib/utils";
import { readDb } from "@/lib/server/db";
import { leadRows } from "@/lib/server/dashboard";

export default async function InboxPage({
  searchParams,
}: {
  searchParams: Promise<{ lead?: string }>;
}) {
  const { lead: selectedId } = await searchParams;
  const db = await readDb();
  const rows = leadRows(db);
  const selected = db.leads.find((l) => l.id === (selectedId ?? rows[0]?.id));
  const escalations = rows.filter((r) => r.status === "needs_human");
  const alerts = db.notifications
    .filter((n) => n.tone === "danger")
    .slice(-3)
    .reverse();

  return (
    <>
      <PageHeader title="Inbox" subtitle="Every conversation the AI front desk is handling." />

      {(escalations.length > 0 || alerts.length > 0) && (
        <div className="mb-5 flex flex-col gap-2" data-testid="escalation-alerts">
          {escalations.map((r) => (
            <Link
              key={r.id}
              href={`/dashboard/inbox?lead=${r.id}`}
              className="border-danger/40 bg-danger/10 text-bone flex items-center gap-3 rounded-xl border px-4 py-3 text-sm"
            >
              <AlertTriangle className="text-danger size-4" />
              <span className="flex-1">
                <strong>{r.name ?? r.id}</strong> needs a human:{" "}
                {r.lastMessage?.text ?? "open the conversation"}
              </span>
              <span className="text-danger">Open →</span>
            </Link>
          ))}
          {alerts
            .filter((n) => n.eventType !== "escalation")
            .map((n) => (
              <div
                key={n.id}
                className="border-warning/40 bg-warning/10 text-bone flex items-center gap-3 rounded-xl border px-4 py-3 text-sm"
              >
                <AlertTriangle className="text-warning size-4" />
                <span className="flex-1">
                  <strong>{n.title}.</strong> {n.message}
                </span>
                <span className="text-dim font-mono text-[11px]">{ago(n.at)}</span>
              </div>
            ))}
        </div>
      )}

      <Panel className="grid h-[calc(100dvh-15rem)] min-h-[28rem] grid-cols-[20rem_minmax(0,1fr)] overflow-hidden">
        <ul className="border-line overflow-y-auto border-r" data-testid="conversation-list">
          {rows.length === 0 && (
            <Empty>No conversations yet. Send a message from the live demo.</Empty>
          )}
          {rows.map((r) => (
            <li key={r.id}>
              <Link
                href={`/dashboard/inbox?lead=${r.id}`}
                className={cn(
                  "border-line hover:bg-elevated/60 block border-b px-4 py-3",
                  selected?.id === r.id && "bg-elevated",
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-bone truncate text-sm">{r.name ?? "Unknown customer"}</span>
                  <StatusPill status={r.status} />
                </div>
                <p className="text-dim mt-1 truncate text-sm">{r.lastMessage?.text ?? "—"}</p>
                <div className="mt-1 flex items-center justify-between">
                  <ChannelTag channel={r.channel} />
                  <span className="text-dim font-mono text-[11px]">{ago(r.updatedAt)}</span>
                </div>
              </Link>
            </li>
          ))}
        </ul>

        {selected ? (
          <section className="flex min-h-0 flex-col" data-testid="conversation-detail">
            <header className="border-line flex flex-wrap items-center gap-x-6 gap-y-1 border-b px-6 py-4">
              <h2 className="font-heading text-bone text-2xl">
                {selected.name ?? "Unknown customer"}
              </h2>
              <StatusPill status={selected.status} />
              <span className="text-dim font-mono text-xs">{selected.id}</span>
              {selected.phone && (
                <span className="text-dim font-mono text-xs">{selected.phone}</span>
              )}
              <ChannelTag channel={selected.channel} />
              <MoodLine
                start={selected.moodStart}
                mood={selected.mood}
                concerns={selected.concerns}
              />
            </header>
            <div className="flex min-h-0 flex-1 flex-col-reverse overflow-y-auto px-6 py-5">
              <div className="flex flex-col gap-3">
                {selected.messages.map((m) =>
                  m.role === "system" ? (
                    <p
                      key={m.id}
                      className="border-warning/30 bg-warning/10 text-warning mx-auto rounded-full border px-3 py-1 font-mono text-xs"
                    >
                      {m.text}
                    </p>
                  ) : (
                    <div
                      key={m.id}
                      className={cn(
                        "max-w-[70%]",
                        m.role === "customer" ? "self-start" : "self-end text-right",
                      )}
                    >
                      <p className="text-dim mb-1 font-mono text-[10px] tracking-widest uppercase">
                        {m.role === "customer"
                          ? (selected.name ?? "Customer")
                          : m.role === "ai"
                            ? "AI front desk"
                            : "SmileCare team"}{" "}
                        · {when(m.at)}
                      </p>
                      <p
                        className={cn(
                          "inline-block rounded-2xl px-4 py-2.5 text-left text-[15px]",
                          m.role === "customer" && "border-line bg-elevated text-bone border",
                          m.role === "ai" && "bg-indigo/90 text-white",
                          m.role === "owner" && "bg-warning/90 text-ink",
                        )}
                      >
                        {m.text}
                      </p>
                    </div>
                  ),
                )}
              </div>
            </div>
            <OwnerConsole leadId={selected.id} aiPaused={selected.aiPaused} />
          </section>
        ) : (
          <Empty>Select a conversation.</Empty>
        )}
      </Panel>
    </>
  );
}
