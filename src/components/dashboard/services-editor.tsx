"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { Service } from "@/lib/domain/types";
import { cn } from "@/lib/utils";

const input =
  "h-9 rounded-lg border border-line bg-elevated px-3 text-sm text-bone focus:ring-2 focus:ring-indigo/60 focus:outline-none";

async function send(url: string, method: "POST" | "PATCH", body: unknown) {
  const res = await fetch(url, {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok)
    throw new Error(
      ((await res.json().catch(() => null)) as { message?: string } | null)?.message ??
        `Request failed (${res.status})`,
    );
}

function Row({ s, onError }: { s: Service; onError: (m: string | null) => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [draft, setDraft] = useState({
    name: s.name,
    durationMin: s.durationMin,
    priceInr: s.priceInr,
  });
  const dirty =
    draft.name !== s.name || draft.durationMin !== s.durationMin || draft.priceInr !== s.priceInr;
  const act = (body: Partial<Service>) =>
    start(async () => {
      onError(null);
      try {
        await send(`/api/services/${s.id}`, "PATCH", body);
        router.refresh();
      } catch (e) {
        onError((e as Error).message);
      }
    });

  return (
    <tr
      className={cn("border-line border-b last:border-0", !s.active && "opacity-50")}
      data-testid="service-row"
    >
      <td className="px-4 py-2">
        <input
          className={cn(input, "w-full")}
          aria-label="Service name"
          value={draft.name}
          onChange={(e) => setDraft({ ...draft, name: e.target.value })}
        />
      </td>
      <td className="px-4 py-2">
        <input
          className={cn(input, "w-24")}
          type="number"
          min={10}
          step={5}
          aria-label="Duration in minutes"
          value={draft.durationMin}
          onChange={(e) => setDraft({ ...draft, durationMin: Number(e.target.value) })}
        />
      </td>
      <td className="px-4 py-2">
        <input
          className={cn(input, "w-28")}
          type="number"
          min={0}
          step={1}
          aria-label="Price in rupees"
          value={draft.priceInr}
          onChange={(e) => setDraft({ ...draft, priceInr: Number(e.target.value) })}
        />
      </td>
      <td className="px-4 py-2 text-sm">
        {s.active ? (
          <span className="text-success">Active</span>
        ) : (
          <span className="text-dim">Archived</span>
        )}
      </td>
      <td className="px-4 py-2 text-right whitespace-nowrap">
        {dirty && (
          <button
            disabled={pending}
            onClick={() => act(draft)}
            className="bg-indigo mr-2 rounded-lg px-3 py-1.5 text-sm text-white disabled:opacity-40"
          >
            Save
          </button>
        )}
        <button
          disabled={pending}
          onClick={() => act({ active: !s.active })}
          className="border-line text-dim hover:text-bone rounded-lg border px-3 py-1.5 text-sm disabled:opacity-40"
        >
          {s.active ? "Archive" : "Restore"}
        </button>
      </td>
    </tr>
  );
}

export function ServicesEditor({ services }: { services: Service[] }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [draft, setDraft] = useState({ name: "", durationMin: 30, priceInr: 500 });

  return (
    <>
      <table className="w-full text-left" data-testid="services-table">
        <thead className="border-line text-dim border-b font-mono text-[11px] tracking-widest uppercase">
          <tr>
            {["Service", "Minutes", "Price (₹)", "Status", ""].map((h) => (
              <th key={h} className="px-4 py-3 font-normal">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {services.map((s) => (
            <Row
              key={`${s.id}-${s.name}-${s.durationMin}-${s.priceInr}-${s.active}`}
              s={s}
              onError={setError}
            />
          ))}
        </tbody>
      </table>
      <form
        className="border-line flex flex-wrap items-center gap-2 border-t p-4"
        onSubmit={(e) => {
          e.preventDefault();
          start(async () => {
            setError(null);
            try {
              await send("/api/services", "POST", draft);
              setDraft({ name: "", durationMin: 30, priceInr: 500 });
              router.refresh();
            } catch (err) {
              setError((err as Error).message);
            }
          });
        }}
      >
        <input
          className={cn(input, "min-w-56 flex-1")}
          placeholder="New service name"
          aria-label="New service name"
          value={draft.name}
          onChange={(e) => setDraft({ ...draft, name: e.target.value })}
          required
          minLength={2}
        />
        <input
          className={cn(input, "w-24")}
          type="number"
          min={10}
          step={5}
          aria-label="New service minutes"
          value={draft.durationMin}
          onChange={(e) => setDraft({ ...draft, durationMin: Number(e.target.value) })}
        />
        <input
          className={cn(input, "w-28")}
          type="number"
          min={0}
          aria-label="New service price"
          value={draft.priceInr}
          onChange={(e) => setDraft({ ...draft, priceInr: Number(e.target.value) })}
        />
        <button
          disabled={pending}
          className="bg-indigo h-9 rounded-lg px-4 text-sm text-white disabled:opacity-40"
        >
          Add service
        </button>
      </form>
      {error && (
        <p role="alert" className="text-danger px-4 pb-4 text-sm">
          {error}
        </p>
      )}
    </>
  );
}
