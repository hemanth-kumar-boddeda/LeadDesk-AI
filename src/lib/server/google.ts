import "server-only";
import { randomBytes } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { CLINIC_TZ } from "@/lib/domain/time";

/**
 * Optional Google Calendar integration over the REST API (no googleapis dependency).
 * Tokens live in a server-side file next to the demo data and are never sent to the browser.
 */

export const OAUTH_STATE_COOKIE = "ld_google_oauth_state";

export const GOOGLE_SCOPES = [
  "https://www.googleapis.com/auth/calendar.events",
  "https://www.googleapis.com/auth/calendar.freebusy",
];

const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const REVOKE_URL = "https://oauth2.googleapis.com/revoke";
const API = "https://www.googleapis.com/calendar/v3";
const TIMEOUT_MS = 10_000;

export class CalendarError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = "CalendarError";
  }
}

interface StoredToken {
  access_token: string;
  refresh_token: string;
  /** epoch ms */
  expires_at: number;
  scope?: string;
  connected_at: string;
}

export const googleConfigured = (env = process.env) =>
  Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
export const calendarId = () => process.env.GOOGLE_CALENDAR_ID || "primary";

const tokenFile = () =>
  process.env.GOOGLE_TOKEN_FILE ??
  path.join(
    path.dirname(
      process.env.LEADDESK_DATA_FILE ?? path.join(process.cwd(), ".data", "leaddesk.json"),
    ),
    "google-token.json",
  );

async function readToken(): Promise<StoredToken | null> {
  try {
    return JSON.parse(await readFile(tokenFile(), "utf8")) as StoredToken;
  } catch {
    return null;
  }
}

async function writeToken(t: StoredToken) {
  await mkdir(path.dirname(tokenFile()), { recursive: true });
  await writeFile(tokenFile(), JSON.stringify(t), { mode: 0o600 });
}

export async function googleConnected(): Promise<boolean> {
  return googleConfigured() && (await readToken()) !== null;
}

export async function connectionInfo() {
  const t = await readToken();
  return {
    configured: googleConfigured(),
    connected: googleConfigured() && t !== null,
    connectedAt: t?.connected_at ?? null,
    calendarId: calendarId(),
  };
}

export function redirectUri(requestUrl: string): string {
  return (
    process.env.GOOGLE_REDIRECT_URI || new URL("/api/auth/google/callback", requestUrl).toString()
  );
}

export function newOAuthState() {
  return randomBytes(24).toString("base64url");
}

export function authUrl(state: string, redirect: string): string {
  const u = new URL(AUTH_URL);
  u.search = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID!,
    redirect_uri: redirect,
    response_type: "code",
    scope: GOOGLE_SCOPES.join(" "),
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "true",
    state,
  }).toString();
  return u.toString();
}

async function call(url: string, init: RequestInit = {}): Promise<Response> {
  try {
    return await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (e) {
    throw new CalendarError(`Google Calendar unreachable: ${(e as Error).name}`);
  }
}

async function tokenRequest(body: Record<string, string>) {
  const res = await call(TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: process.env.GOOGLE_CLIENT_ID!,
      client_secret: process.env.GOOGLE_CLIENT_SECRET!,
      ...body,
    }),
  });
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok)
    throw new CalendarError(
      `Google token request failed (${res.status}): ${String(json.error ?? "unknown")}`,
      res.status,
    );
  return json as {
    access_token: string;
    refresh_token?: string;
    expires_in: number;
    scope?: string;
  };
}

/** OAuth callback: exchange the code and store the tokens server-side. */
export async function exchangeCode(code: string, redirect: string) {
  const t = await tokenRequest({ code, grant_type: "authorization_code", redirect_uri: redirect });
  if (!t.refresh_token)
    throw new CalendarError(
      "Google did not return a refresh token. Remove LeadDesk's access in your Google account and connect again.",
    );
  await writeToken({
    access_token: t.access_token,
    refresh_token: t.refresh_token,
    expires_at: Date.now() + t.expires_in * 1000,
    scope: t.scope,
    connected_at: new Date().toISOString(),
  });
}

async function accessToken(): Promise<string> {
  const t = await readToken();
  if (!t) throw new CalendarError("Google Calendar is not connected.");
  if (t.expires_at - 60_000 > Date.now()) return t.access_token;
  const fresh = await tokenRequest({ refresh_token: t.refresh_token, grant_type: "refresh_token" });
  await writeToken({
    ...t,
    access_token: fresh.access_token,
    expires_at: Date.now() + fresh.expires_in * 1000,
  });
  return fresh.access_token;
}

async function api<T>(method: string, pathname: string, body?: unknown): Promise<T> {
  const token = await accessToken();
  const res = await call(`${API}${pathname}`, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      ...(body ? { "content-type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 204) return undefined as T;
  const json = (await res.json().catch(() => ({}))) as T & { error?: { message?: string } };
  // 410 Gone on delete means the event is already removed: treat as success.
  if (!res.ok && !(method === "DELETE" && res.status === 410)) {
    throw new CalendarError(
      `Google Calendar ${method} failed (${res.status}): ${json.error?.message ?? "unknown error"}`,
      res.status,
    );
  }
  return json;
}

/** Busy intervals (UTC ISO) on the clinic calendar between two instants. */
export async function freeBusy(
  timeMin: string,
  timeMax: string,
): Promise<{ start: string; end: string }[]> {
  const id = calendarId();
  const r = await api<{
    calendars: Record<string, { busy?: { start: string; end: string }[]; errors?: unknown[] }>;
  }>("POST", "/freeBusy", {
    timeMin,
    timeMax,
    timeZone: CLINIC_TZ,
    items: [{ id }],
  });
  const cal = r.calendars?.[id];
  if (!cal || cal.errors?.length)
    throw new CalendarError("Google free/busy returned an error for the clinic calendar.");
  return cal.busy ?? [];
}

export interface EventInput {
  summary: string;
  description: string;
  startsAt: string;
  endsAt: string;
}

const eventBody = (e: EventInput) => ({
  summary: e.summary,
  description: e.description,
  start: { dateTime: e.startsAt, timeZone: CLINIC_TZ },
  end: { dateTime: e.endsAt, timeZone: CLINIC_TZ },
  reminders: { useDefault: true },
});

const eventsPath = () => `/calendars/${encodeURIComponent(calendarId())}/events`;

export async function createEvent(e: EventInput): Promise<string> {
  const r = await api<{ id: string }>("POST", eventsPath(), eventBody(e));
  return r.id;
}

export async function updateEvent(id: string, e: EventInput): Promise<void> {
  await api("PATCH", `${eventsPath()}/${encodeURIComponent(id)}`, eventBody(e));
}

export async function deleteEvent(id: string): Promise<void> {
  await api("DELETE", `${eventsPath()}/${encodeURIComponent(id)}`);
}

/** Revokes the grant at Google (best effort) and deletes the stored tokens. */
export async function disconnect(): Promise<void> {
  const t = await readToken();
  if (t) {
    await call(REVOKE_URL, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ token: t.refresh_token }),
    }).catch(() => undefined);
  }
  await rm(tokenFile(), { force: true });
}
