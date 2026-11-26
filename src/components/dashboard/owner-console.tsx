"use client";

import { Bot, SendHorizontal, UserRound } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { cn } from "@/lib/utils";

async function post(url: string, body: unknown) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok)
    throw new Error(
      ((await res.json().catch(() => null)) as { message?: string } | null)?.message ??
        `Request failed (${res.status})`,
    );
}

/** Owner controls for one conversation: reply manually, take over, hand back to the AI. */
export function OwnerConsole({ leadId, aiPaused }: { leadId: string; aiPaused: boolean }) {
  const router = useRouter();
  const [text, setText] = useState("");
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

  return (
    <div className="border-line border-t p-4">
      <div className="mb-3 flex items-center justify-between gap-3">
        <p
          className={cn(
            "flex items-center gap-2 text-sm",
            aiPaused ? "text-warning" : "text-success",
          )}
        >
          {aiPaused ? <UserRound className="size-4" /> : <Bot className="size-4" />}
          {aiPaused
            ? "You are handling this chat. AI replies are paused."
            : "AI front desk is replying."}
        </p>
        <button
          type="button"
          disabled={pending}
          data-testid={aiPaused ? "resume-ai" : "take-over"}
          onClick={() =>
            run(() => post(aiPaused ? "/api/owner/resume-ai" : "/api/owner/takeover", { leadId }))
          }
          className="border-line bg-elevated text-bone hover:border-indigo/50 rounded-lg border px-3 py-1.5 text-sm disabled:opacity-40"
        >
          {aiPaused ? "Return to AI" : "Take over"}
        </button>
      </div>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const t = text.trim();
          if (!t) return;
          run(async () => {
            await post("/api/owner/message", { leadId, text: t });
            setText("");
          });
        }}
      >
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Reply as the SmileCare team"
          aria-label="Owner reply"
          className="border-line bg-elevated text-bone placeholder:text-dim focus:ring-indigo/60 h-11 min-w-0 flex-1 rounded-xl border px-4 focus:ring-2 focus:outline-none"
        />
        <button
          type="submit"
          disabled={pending || !text.trim()}
          aria-label="Send reply"
          className="bg-indigo grid size-11 place-items-center rounded-xl text-white disabled:opacity-40"
        >
          <SendHorizontal className="size-5" />
        </button>
      </form>
      {aiPaused || (
        <p className="text-dim mt-2 text-xs">Sending a reply takes the chat over from the AI.</p>
      )}
      {error && (
        <p role="alert" className="text-danger mt-2 text-sm">
          {error}
        </p>
      )}
    </div>
  );
}
