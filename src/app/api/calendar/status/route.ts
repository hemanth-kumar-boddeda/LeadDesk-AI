import { calendarMode } from "@/lib/server/calendar";
import { readDb } from "@/lib/server/db";
import { connectionInfo } from "@/lib/server/google";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Connection state for the owner UI. Never includes tokens or secrets. */
export async function GET() {
  const db = await readDb();
  const lastSyncError = db.appointments.findLast((a) => a.googleSyncError)?.googleSyncError ?? null;
  return Response.json({
    ...(await connectionInfo()),
    mode: await calendarMode(db),
    lastSyncError,
  });
}
