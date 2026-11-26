import { cookies } from "next/headers";
import {
  authUrl,
  googleConfigured,
  newOAuthState,
  OAUTH_STATE_COOKIE as STATE_COOKIE,
  redirectUri,
} from "@/lib/server/google";
import { jsonError } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Starts Google OAuth. Secrets stay on the server; the browser only sees Google's consent page. */
export async function GET(req: Request) {
  if (!googleConfigured()) {
    return jsonError(
      503,
      "google_not_configured",
      "Google Calendar is not configured. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in .env.local, then restart.",
    );
  }
  const state = newOAuthState();
  (await cookies()).set(STATE_COOKIE, state, {
    httpOnly: true,
    sameSite: "lax",
    secure: new URL(req.url).protocol === "https:",
    path: "/api/auth/google",
    maxAge: 600,
  });
  return Response.redirect(authUrl(state, redirectUri(req.url)), 302);
}
