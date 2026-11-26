import { z } from "zod";
import { readDb, withDb } from "@/lib/server/db";
import { googleConnected } from "@/lib/server/google";
import { jsonError, parseJson } from "@/lib/server/http";
import { calendarSnapshot } from "@/lib/server/snapshot";
import { clinicNow } from "@/lib/domain/time";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return Response.json((await readDb()).settings);
}

const Body = z.strictObject({
  aiAutoReply: z.boolean().optional(),
  calendarMode: z.enum(["demo", "google"]).optional(),
});

export async function POST(req: Request) {
  const body = await parseJson(req, Body);
  if (!body.ok) return body.res;
  if (body.data.calendarMode === "google" && !(await googleConnected())) {
    return jsonError(
      409,
      "google_not_connected",
      "Connect Google Calendar before switching off demo calendar mode.",
    );
  }
  const db = await withDb((d) => {
    Object.assign(
      d.settings,
      Object.fromEntries(Object.entries(body.data).filter(([, v]) => v !== undefined)),
    );
    return structuredClone(d);
  });
  return Response.json({
    settings: db.settings,
    calendar: await calendarSnapshot(db, clinicNow()),
  });
}
