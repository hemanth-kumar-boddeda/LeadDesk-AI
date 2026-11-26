import "server-only";
import { randomUUID } from "node:crypto";
import type { DateTime } from "luxon";
import { currentStore } from "./store";
import { SEED_SERVICES } from "@/lib/domain/business";
import type { AvailabilityView, TraceStep } from "@/lib/demo/types";
import type { Concern, LeadStatus, Mood } from "@/lib/domain/leads";
import { buildSeed } from "@/lib/domain/seed";
import { clinicNow, toUtcIso } from "@/lib/domain/time";
import type { Appointment, Block, Service, ServiceId } from "@/lib/domain/types";

export type Channel = "website" | "whatsapp" | "instagram" | "phone";

export interface StoredMessage {
  id: string;
  role: "customer" | "ai" | "owner" | "system";
  text: string;
  at: string;
}

export interface Lead {
  id: string;
  channel: Channel;
  name?: string;
  phone?: string;
  serviceId?: ServiceId;
  intent?: string;
  urgency?: "Low" | "Normal" | "High";
  /** Mood when it was first recorded, and now; set by the agent's record_customer_sentiment tool. */
  moodStart?: Mood;
  mood?: Mood;
  concerns?: Concern[];
  status: LeadStatus;
  /** Status to return to when the owner hands control back to the AI. */
  statusBeforeHuman?: LeadStatus;
  aiPaused: boolean;
  appointmentId?: string;
  messages: StoredMessage[];
  /** Claude conversation, appended verbatim (thinking blocks included). */
  agentHistory?: unknown[];
  trace?: TraceStep[];
  availability?: AvailabilityView;
  createdAt: string;
  updatedAt: string;
}

export interface OwnerNotification {
  id: string;
  leadId?: string;
  eventType: string;
  title: string;
  message: string;
  tone: "success" | "danger" | "info";
  at: string;
  read: boolean;
}

export interface AuditEntry {
  id: string;
  at: string;
  action: string;
  leadId?: string;
  appointmentId?: string;
  detail?: string;
}

export interface Db {
  version: 1;
  /** Clinic date (YYYY-MM-DD) the seed was built for, i.e. "tomorrow" at seed time. */
  seededFor: string;
  seq: number;
  services: Service[];
  appointments: Appointment[];
  blocks: Block[];
  leads: Lead[];
  notifications: OwnerNotification[];
  audit: AuditEntry[];
  /** Booking idempotency key → appointment id. */
  idempotency: Record<string, string>;
  settings: { aiAutoReply: boolean; calendarMode: "demo" | "google" };
}

export function seedDb(now: DateTime = clinicNow()): Db {
  const { appointments, blocks } = buildSeed(now);
  return {
    version: 1,
    seededFor: now.plus({ days: 1 }).toISODate()!,
    seq: 2040,
    services: structuredClone(SEED_SERVICES),
    appointments,
    blocks,
    leads: [],
    notifications: [],
    audit: [{ id: randomUUID(), at: toUtcIso(now), action: "demo.seeded" }],
    idempotency: {},
    settings: { aiAutoReply: true, calendarMode: "demo" },
  };
}

async function load(): Promise<Db> {
  const now = clinicNow();
  const raw = await currentStore().read();
  if (raw) {
    try {
      const db = JSON.parse(raw) as Db;
      // ponytail: a stale demo day is reseeded rather than migrated; real persistence would keep history.
      if (db.version === 1 && db.seededFor === now.plus({ days: 1 }).toISODate()) {
        // Older files predate some settings.
        const saved: Partial<Db["settings"]> = db.settings ?? {};
        db.settings = {
          aiAutoReply: saved.aiAutoReply ?? true,
          calendarMode: saved.calendarMode ?? "demo",
        };
        return db;
      }
    } catch (e) {
      if (!(e instanceof SyntaxError)) throw e;
    }
  }
  const fresh = seedDb(now);
  await save(fresh);
  return fresh;
}

async function save(db: Db): Promise<void> {
  const store = currentStore();
  // a hosted key-value value has a size limit; the audit log is the only unbounded part
  if (store.kind === "redis") db.audit = db.audit.slice(-300);
  await store.write(store.kind === "file" ? JSON.stringify(db, null, 2) : JSON.stringify(db));
}

// ponytail: one in-process lock serialises every write. Fine for a single Node process;
// move to Supabase/Postgres transactions + a unique (starts_at) constraint for multi-instance.
// Kept on globalThis: Next.js can load this module once per route bundle, and every route
// must share one lock or two routes could write concurrently.
const g = globalThis as typeof globalThis & { __leaddeskDbQueue?: Promise<unknown> };
g.__leaddeskDbQueue ??= Promise.resolve();

/** Run fn with exclusive access; the db is saved after fn resolves (not if it throws). */
export function withDb<T>(fn: (db: Db) => T | Promise<T>): Promise<T> {
  const run = g.__leaddeskDbQueue!.then(async () => {
    // cross-instance lock (a no-op for the file store), then read-modify-write
    const release = await currentStore().lock();
    try {
      const db = await load();
      const result = await fn(db);
      await save(db);
      return result;
    } finally {
      await release();
    }
  });
  g.__leaddeskDbQueue = run.catch(() => undefined);
  return run;
}

/** Read a consistent snapshot (waits for pending writes). */
export function readDb(): Promise<Db> {
  const run = g.__leaddeskDbQueue!.then(load);
  g.__leaddeskDbQueue = run.catch(() => undefined);
  return run;
}

export async function resetDb(now: DateTime = clinicNow()): Promise<Db> {
  return withDb((db) => {
    Object.assign(db, seedDb(now));
    return db;
  });
}

export const newId = () => randomUUID();

export function nextLeadId(db: Db): string {
  db.seq += 1;
  return `LD-${db.seq}`;
}

export function audit(
  db: Db,
  now: DateTime,
  action: string,
  extra: Omit<AuditEntry, "id" | "at" | "action"> = {},
) {
  db.audit.push({ id: randomUUID(), at: toUtcIso(now), action, ...extra });
}

export function createLead(db: Db, now: DateTime, channel: Channel): Lead {
  const at = toUtcIso(now);
  const lead: Lead = {
    id: nextLeadId(db),
    channel,
    status: "new",
    aiPaused: false,
    messages: [],
    createdAt: at,
    updatedAt: at,
  };
  db.leads.push(lead);
  audit(db, now, "lead.created", { leadId: lead.id, detail: channel });
  return lead;
}
