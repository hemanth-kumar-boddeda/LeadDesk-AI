import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DateTime } from "luxon";
import { afterEach, beforeEach } from "vitest";
import { CLINIC_TZ } from "@/lib/domain/time";
import { createLead, readDb, resetDb, withDb } from "@/lib/server/db";
import type { ToolContext } from "@/lib/server/tools";

/** Thu 26 Nov 2026 10:54 IST — tomorrow is Friday. */
export const NOW = DateTime.fromISO("2026-11-26T10:54:00", { zone: CLINIC_TZ });

/** Isolated data file + pinned clock per test. */
export function withTempDb() {
  let dir = "";
  beforeEach(async () => {
    dir = mkdtempSync(path.join(tmpdir(), "leaddesk-"));
    process.env.LEADDESK_DATA_FILE = path.join(dir, "db.json");
    process.env.DEMO_NOW = NOW.toISO()!;
    await resetDb(NOW);
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
    delete process.env.LEADDESK_DATA_FILE;
    delete process.env.DEMO_NOW;
  });
}

export async function newLeadCtx(): Promise<ToolContext> {
  const lead = await withDb((db) => createLead(db, NOW, "whatsapp"));
  return { leadId: lead.id, now: NOW };
}

export const getLead = async (id: string) => (await readDb()).leads.find((l) => l.id === id)!;
