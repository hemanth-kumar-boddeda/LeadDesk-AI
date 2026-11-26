import { timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { withDb, audit } from "@/lib/server/db";
import {
  exchangeCode,
  googleConfigured,
  OAUTH_STATE_COOKIE,
  redirectUri,
} from "@/lib/server/google";
import { clinicNow } from "@/lib/domain/time";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const back = (req: Request, status: string) =>
  Response.redirect(new URL(`/dashboard/settings?calendar=${status}`, req.url), 302);

function sameState(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export async function GET(req: Request) {
  if (!googleConfigured()) return back(req, "not_configured");
  const url = new URL(req.url);
  const jar = await cookies();
  const expected = jar.get(OAUTH_STATE_COOKIE)?.value;
  jar.delete({ name: OAUTH_STATE_COOKIE, path: "/api/auth/google" });

  const state = url.searchParams.get("state") ?? "";
  if (!expected || !sameState(state, expected))
    return new Response("Invalid OAuth state. Start the connection again.", { status: 400 });
  if (url.searchParams.get("error")) return back(req, "denied");
  const code = url.searchParams.get("code");
  if (!code) return new Response("Missing authorization code.", { status: 400 });

  try {
    await exchangeCode(code, redirectUri(req.url));
  } catch (e) {
    console.error("[google] code exchange failed", e);
    return back(req, "error");
  }
  await withDb((db) => {
    db.settings.calendarMode = "google";
    audit(db, clinicNow(), "calendar.google_connected");
  });
  return back(req, "connected");
}
