"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

async function post(url: string, body?: unknown) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok)
    throw new Error(
      ((await res.json().catch(() => null)) as { message?: string } | null)?.message ??
        `Request failed (${res.status})`,
    );
}

function useAction() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<void>) =>
    start(async () => {
      setError(null);
      try {
        await fn();
        router.refresh();
      } catch (e) {
        setError((e as Error).message);
      }
    });
  return { run, pending, error };
}

export function AutoReplyToggle({ on }: { on: boolean }) {
  const { run, pending, error } = useAction();
  return (
    <div>
      <button
        role="switch"
        aria-checked={on}
        aria-label="AI auto-reply"
        disabled={pending}
        onClick={() => run(() => post("/api/demo/settings", { aiAutoReply: !on }))}
        className={`relative h-6 w-11 rounded-full transition-colors disabled:opacity-40 ${on ? "bg-indigo" : "bg-white/15"}`}
      >
        <span
          className={`absolute top-1 size-4 rounded-full bg-white transition-all ${on ? "right-1" : "left-1"}`}
        />
      </button>
      {error && <p className="text-danger mt-1 text-xs">{error}</p>}
    </div>
  );
}

export function CalendarConnection({
  configured,
  connected,
  mode,
}: {
  configured: boolean;
  connected: boolean;
  mode: "demo" | "google";
}) {
  const { run, pending, error } = useAction();
  const btn = "rounded-lg px-3 py-1.5 text-sm disabled:opacity-40";
  if (!configured) {
    return (
      <p className="text-dim text-sm">
        Not configured. Add <code className="text-bone font-mono">GOOGLE_CLIENT_ID</code> and{" "}
        <code className="text-bone font-mono">GOOGLE_CLIENT_SECRET</code> to{" "}
        <code className="text-bone font-mono">.env.local</code> and restart. Until then LeadDesk
        uses the Demo Calendar.
      </p>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      {connected ? (
        <>
          <button
            disabled={pending}
            onClick={() =>
              run(() =>
                post("/api/demo/settings", { calendarMode: mode === "google" ? "demo" : "google" }),
              )
            }
            className={`${btn} border-line text-bone border`}
          >
            {mode === "google" ? "Use Demo Calendar instead" : "Use Google Calendar"}
          </button>
          <button
            disabled={pending}
            onClick={() => run(() => post("/api/calendar/disconnect"))}
            className={`${btn} border-danger/40 text-danger border`}
          >
            Disconnect
          </button>
        </>
      ) : (
        <a href="/api/auth/google" className={`${btn} bg-indigo text-white`}>
          Connect Google Calendar
        </a>
      )}
      {error && <p className="text-danger w-full text-xs">{error}</p>}
    </div>
  );
}
