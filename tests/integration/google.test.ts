import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PATCH } from "@/app/api/appointments/[id]/route";
import { POST as createAppointment } from "@/app/api/appointments/route";
import { readDb, withDb } from "@/lib/server/db";
import {
  authUrl,
  connectionInfo,
  disconnect,
  exchangeCode,
  GOOGLE_SCOPES,
} from "@/lib/server/google";
import { calendarSnapshot } from "@/lib/server/snapshot";
import { runTool } from "@/lib/server/tools";
import { newLeadCtx, NOW, withTempDb } from "./helpers";

withTempDb();

type Call = { method: string; url: string; body: unknown };
let calls: Call[] = [];
let busy: { start: string; end: string }[] = [];
let failing: "freebusy" | "events" | null = null;
let tokenFile = "";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

beforeEach(async () => {
  calls = [];
  busy = [];
  failing = null;
  process.env.GOOGLE_CLIENT_ID = "client-id";
  process.env.GOOGLE_CLIENT_SECRET = "client-secret";
  tokenFile = path.join(path.dirname(process.env.LEADDESK_DATA_FILE!), "google-token.json");
  process.env.GOOGLE_TOKEN_FILE = tokenFile;
  writeFileSync(
    tokenFile,
    JSON.stringify({
      access_token: "old",
      refresh_token: "refresh-1",
      expires_at: Date.now() - 1000,
      connected_at: "x",
    }),
  );
  await withDb((db) => {
    db.settings.calendarMode = "google";
  });

  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    const raw = init?.body;
    const body =
      raw instanceof URLSearchParams
        ? Object.fromEntries(raw)
        : typeof raw === "string"
          ? JSON.parse(raw)
          : undefined;
    calls.push({ method, url, body });
    if (url.startsWith("https://oauth2.googleapis.com/token")) {
      return json(
        body?.grant_type === "authorization_code"
          ? { access_token: "a1", refresh_token: "r1", expires_in: 3600 }
          : { access_token: "fresh", expires_in: 3600 },
      );
    }
    if (url.startsWith("https://oauth2.googleapis.com/revoke")) return json({});
    if (url.endsWith("/freeBusy")) {
      if (failing === "freebusy") return json({ error: { message: "backend error" } }, 503);
      return json({ calendars: { primary: { busy } } });
    }
    if (url.includes("/events")) {
      if (failing === "events") return json({ error: { message: "quota" } }, 403);
      if (method === "POST") return json({ id: "evt_1" });
      if (method === "DELETE") return new Response(null, { status: 204 });
      return json({ id: "evt_1" });
    }
    return json({ error: { message: "unexpected" } }, 404);
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  for (const k of ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "GOOGLE_TOKEN_FILE"])
    delete process.env[k];
});

const calendarCalls = () => calls.filter((c) => c.url.includes("googleapis.com/calendar"));

describe("OAuth", () => {
  it("builds a consent URL for offline calendar access with state", () => {
    const u = new URL(authUrl("state-123", "http://localhost:3000/api/auth/google/callback"));
    expect(u.origin + u.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    expect(u.searchParams.get("scope")).toBe(GOOGLE_SCOPES.join(" "));
    expect(u.searchParams.get("access_type")).toBe("offline");
    expect(u.searchParams.get("state")).toBe("state-123");
    expect(u.toString()).not.toContain("client-secret");
  });

  it("stores tokens server-side on code exchange and reports status without secrets", async () => {
    await exchangeCode("code-1", "http://x/cb");
    const stored = JSON.parse(readFileSync(tokenFile, "utf8"));
    expect(stored).toMatchObject({ access_token: "a1", refresh_token: "r1" });
    const info = await connectionInfo();
    expect(info).toMatchObject({ configured: true, connected: true, calendarId: "primary" });
    expect(JSON.stringify(info)).not.toMatch(/a1|r1|client-secret/);
  });

  it("refreshes an expired access token before calling the API", async () => {
    await runTool(
      "check_availability",
      { service_name: "Teeth Cleaning", requested_date: "tomorrow" },
      await newLeadCtx(),
    );
    const refresh = calls.find((c) => c.url.includes("oauth2.googleapis.com/token"));
    expect(refresh?.body).toMatchObject({
      grant_type: "refresh_token",
      refresh_token: "refresh-1",
    });
    expect(JSON.parse(readFileSync(tokenFile, "utf8")).access_token).toBe("fresh");
  });

  it("disconnect revokes and deletes the tokens", async () => {
    await disconnect();
    expect(calls.some((c) => c.url.includes("/revoke"))).toBe(true);
    expect(existsSync(tokenFile)).toBe(false);
    expect((await connectionInfo()).connected).toBe(false);
  });
});

describe("availability from Google free/busy", () => {
  it("uses real busy time with the buffer, and ignores the demo seed", async () => {
    // Busy 13:00–14:00 IST tomorrow (07:30–08:30Z). Seeded blocks/appointments must not apply.
    busy = [{ start: "2026-11-27T07:30:00Z", end: "2026-11-27T08:30:00Z" }];
    const r = await runTool(
      "check_availability",
      { service_name: "Teeth Cleaning", requested_date: "tomorrow", preferred_time: "13:00" },
      await newLeadCtx(),
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const times = (r.data.slots as { time: string }[]).map((s) => s.time);
    // 12:30 ends at 13:00 (no 15-min gap), 13:00–14:00 busy, 14:00 starts right at the end → all excluded
    expect(times).not.toContain("12:30 PM");
    expect(times).not.toContain("1:00 PM");
    expect(times).not.toContain("2:00 PM");
    // seed lunch (12:30–13:45) and the seeded 11:00 booking are ignored in Google mode
    expect(r.data.total_open).toBeGreaterThan(2);
    const fb = calendarCalls().find((c) => c.url.endsWith("/freeBusy"));
    expect(fb?.body).toMatchObject({
      timeMin: "2026-11-26T18:30:00Z",
      timeMax: "2026-11-27T18:30:00Z",
      timeZone: "Asia/Kolkata",
      items: [{ id: "primary" }],
    });
  });

  it("offers nothing and alerts the owner when Google can't be read", async () => {
    failing = "freebusy";
    const r = await runTool(
      "check_availability",
      { service_name: "Teeth Cleaning", requested_date: "tomorrow" },
      await newLeadCtx(),
    );
    expect(r).toMatchObject({ ok: false, error: "calendar_unavailable" });
    expect((await readDb()).notifications.at(-1)).toMatchObject({
      title: "Google Calendar unavailable",
      tone: "danger",
    });
  });
});

describe("bookings mirror to Google", () => {
  const book = {
    service_name: "Teeth Cleaning",
    starts_at: "2026-11-27T11:00:00Z",
    customer_name: "Hemanth Kumar",
    customer_phone: "9876543210",
  };

  it("creates the event in clinic time and stores its id", async () => {
    const r = await runTool("create_booking", book, await newLeadCtx());
    expect(r).toMatchObject({ ok: true, data: { calendar: "google", time: "4:30 PM" } });
    const ev = calendarCalls().find((c) => c.method === "POST" && c.url.endsWith("/events"));
    expect(ev?.body).toMatchObject({
      summary: "Teeth Cleaning — Hemanth Kumar",
      start: { dateTime: "2026-11-27T11:00:00Z", timeZone: "Asia/Kolkata" },
      end: { dateTime: "2026-11-27T11:30:00Z", timeZone: "Asia/Kolkata" },
    });
    expect((ev?.body as { description: string }).description).toContain("9876543210");
    expect((await readDb()).appointments.find((a) => a.source === "leaddesk")?.googleEventId).toBe(
      "evt_1",
    );
  });

  it("keeps the booking and alerts the owner when the event can't be created", async () => {
    failing = "events";
    const r = await runTool("create_booking", book, await newLeadCtx());
    expect(r.ok).toBe(true);
    const db = await readDb();
    const appt = db.appointments.find((a) => a.source === "leaddesk")!;
    expect(appt.status).toBe("confirmed");
    expect(appt.googleEventId).toBeUndefined();
    expect(appt.googleSyncError).toMatch(/403/);
    expect(db.notifications.some((n) => n.title === "Google Calendar sync failed")).toBe(true);
  });

  it("reschedules and cancels through PATCH, updating Google", async () => {
    await runTool("create_booking", book, await newLeadCtx());
    const id = (await readDb()).appointments.find((a) => a.source === "leaddesk")!.id;
    const patch = (body: unknown) =>
      PATCH(
        new Request(`http://x/api/appointments/${id}`, {
          method: "PATCH",
          body: JSON.stringify(body),
          headers: { "content-type": "application/json" },
        }),
        {
          params: Promise.resolve({ id }),
        },
      );

    // its own Google event (16:30–17:00) must not block moving it to 16:00
    busy = [{ start: "2026-11-27T11:00:00Z", end: "2026-11-27T11:30:00Z" }];
    const moved = await patch({ starts_at: "2026-11-27T10:30:00Z" });
    expect(moved.status).toBe(200);
    expect(calendarCalls().find((c) => c.method === "PATCH")?.body).toMatchObject({
      start: { dateTime: "2026-11-27T10:30:00Z" },
    });

    const cancelled = await patch({ status: "cancelled" });
    expect(cancelled.status).toBe(200);
    expect(
      calendarCalls().some((c) => c.method === "DELETE" && c.url.endsWith("/events/evt_1")),
    ).toBe(true);
    expect((await patch({ status: "cancelled" })).status).toBe(409);
  });

  it("calendar card shows Google busy time and our bookings, not the seed", async () => {
    busy = [{ start: "2026-11-27T05:00:00Z", end: "2026-11-27T06:00:00Z" }];
    const cal = await calendarSnapshot(await readDb(), NOW);
    expect(cal).toMatchObject({ mode: "google", connected: true });
    expect(cal.events.map((e) => e.title)).toEqual(["Busy"]);
  });
});

describe("owner-created appointments (POST /api/appointments)", () => {
  const req = (key?: string) =>
    new Request("http://x/api/appointments", {
      method: "POST",
      headers: { "content-type": "application/json", ...(key ? { "idempotency-key": key } : {}) },
      body: JSON.stringify({
        service_name: "Dental Consultation",
        starts_at: "2026-11-27T04:30:00Z",
        customer_name: "Asha Rao",
        customer_phone: "9123456780",
      }),
    });

  it("requires an idempotency key and books exactly once for retries", async () => {
    expect((await createAppointment(req())).status).toBe(400);
    const [a, b] = await Promise.all([
      createAppointment(req("retry-key-0001")),
      createAppointment(req("retry-key-0001")),
    ]);
    expect([a.status, b.status].sort()).toEqual([200, 201]);
    expect((await readDb()).appointments.filter((x) => x.customerName === "Asha Rao")).toHaveLength(
      1,
    );
  });
});
