import { clinicNow } from "@/lib/domain/time";
import { audit, withDb } from "@/lib/server/db";
import { disconnect } from "@/lib/server/google";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST() {
  await disconnect();
  await withDb((db) => {
    db.settings.calendarMode = "demo";
    audit(db, clinicNow(), "calendar.google_disconnected");
  });
  return Response.json({ connected: false, mode: "demo" });
}
