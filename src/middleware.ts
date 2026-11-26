import { NextResponse, type NextRequest } from "next/server";
import { checkBasicAuth } from "@/lib/auth";

/**
 * Optional password gate for hosted demos: set DEMO_PASSWORD and every page and API route asks
 * for it (the browser shows its own login box). Unset, the app is open, as on a laptop.
 * This also protects the Gemini quota behind /api/chat, /api/tts and /api/live/*.
 */
export function middleware(req: NextRequest) {
  const password = process.env.DEMO_PASSWORD;
  if (!password || checkBasicAuth(req.headers.get("authorization"), password))
    return NextResponse.next();
  return new NextResponse("Password required", {
    status: 401,
    headers: { "WWW-Authenticate": 'Basic realm="LeadDesk demo", charset="UTF-8"' },
  });
}

export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"] };
