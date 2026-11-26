"use client";

import { useCallback } from "react";
import type { AgentEvent } from "@/lib/server/agent";
import { play } from "./sound";
import { useDemoStore } from "./store";
import type { DemoData } from "./types";

const MIN_TYPING_MS = 700;

/** Client side of the agent: posts a turn, reads the SSE stream, and applies each event to the store. */
export function useAgent() {
  const store = useDemoStore();

  const ownerAlert = useCallback(
    (body: string) =>
      store.getState().pushNotice({
        id: crypto.randomUUID(),
        title: "Owner alert",
        body,
        at: new Date().toISOString(),
        tone: "danger",
      }),
    [store],
  );

  const run = useCallback(
    async (url: string, payload: Record<string, unknown>) => {
      const s = store.getState();
      if (s.busy) return;
      s.patch({ busy: true });
      let typingSince = 0;
      const cue = (c: Parameters<typeof play>[0]) => store.getState().sound && play(c);

      const apply = async (e: AgentEvent) => {
        const st = store.getState();
        switch (e.type) {
          case "lead":
            st.patch({ leadId: e.leadId, lead: e.lead });
            break;
          case "message":
            if (e.message.role === "ai" && typingSince) {
              const wait = MIN_TYPING_MS - (Date.now() - typingSince);
              if (wait > 0) await new Promise((r) => setTimeout(r, wait));
              st.patch({ aiTyping: false });
            }
            st.addMessage(e.message);
            cue("tick");
            break;
          case "typing":
            if (e.on) {
              typingSince = Date.now();
              st.patch({ aiTyping: true });
              cue("pulse");
            }
            break; // "off" is applied when the reply lands, so the dots never flicker
          case "trace":
            st.upsertTrace(e.step);
            if (e.step.status === "complete" && e.step.tool) cue("ratchet");
            break;
          case "availability":
            st.patch({ availability: e.availability });
            break;
          case "calendar":
            st.patch({ calendar: e.calendar });
            break;
          case "notice":
            st.pushNotice(e.notice);
            if (e.notice.tone === "success") {
              st.patch({ celebrateAt: Date.now() });
              cue("chime");
            }
            break;
          case "owner_error":
            ownerAlert(e.message);
            break;
          case "done":
            st.patch({ aiTyping: false });
            break;
        }
      };

      try {
        const res = await fetch(url, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(payload),
        });
        if (!res.ok || !res.body) {
          const err = (await res.json().catch(() => null)) as { message?: string } | null;
          ownerAlert(err?.message ?? `Request failed (${res.status}).`);
          return;
        }
        const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
        let buf = "";
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buf += value;
          let i;
          while ((i = buf.indexOf("\n\n")) !== -1) {
            const frame = buf.slice(0, i);
            buf = buf.slice(i + 2);
            const data = frame.startsWith("data: ") ? frame.slice(6) : null;
            if (data) await apply(JSON.parse(data) as AgentEvent);
          }
        }
      } catch {
        ownerAlert("Lost connection to the LeadDesk server.");
      } finally {
        store.getState().patch({ busy: false, aiTyping: false });
      }
    },
    [store, ownerAlert],
  );

  const send = useCallback(
    (text: string) => {
      const { leadId, channel } = store.getState();
      return run("/api/chat", { text, channel, ...(leadId ? { leadId } : {}) });
    },
    [run, store],
  );

  const simulate = useCallback(() => {
    const { leadId, channel, scenario } = store.getState();
    return run("/api/demo/message", { channel, scenario, ...(leadId ? { leadId } : {}) });
  }, [run, store]);

  const reset = useCallback(async () => {
    const data = (await (await fetch("/api/demo/reset", { method: "POST" })).json()) as DemoData;
    const { channel } = store.getState();
    store.getState().replaceAll({ ...data, channel });
    store.getState().patch({
      leadId: undefined,
      ownerTakeover: false,
      aiAutoReply: true,
      celebrateAt: undefined,
    });
  }, [store]);

  /** New conversation, same calendar. */
  const clear = useCallback(() => {
    store.getState().patch({
      leadId: undefined,
      messages: [],
      trace: [],
      lead: { status: "new" },
      availability: { slots: [], state: "idle" },
      notices: [],
      ownerTakeover: false,
      celebrateAt: undefined,
    });
  }, [store]);

  const setAutoReply = useCallback(
    async (on: boolean) => {
      store.getState().patch({ aiAutoReply: on });
      await fetch("/api/demo/settings", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ aiAutoReply: on }),
      });
    },
    [store],
  );

  const setCalendarMode = useCallback(
    async (mode: "demo" | "google") => {
      const res = await fetch("/api/demo/settings", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ calendarMode: mode }),
      });
      const data = (await res.json()) as { calendar?: DemoData["calendar"]; message?: string };
      if (!res.ok || !data.calendar)
        return ownerAlert(data.message ?? "Could not switch calendars.");
      store
        .getState()
        .patch({ calendar: data.calendar, googleAvailable: Boolean(data.calendar.connected) });
    },
    [store, ownerAlert],
  );

  const setTakeover = useCallback(
    async (on: boolean) => {
      const { leadId } = store.getState();
      if (!leadId) return ownerAlert("Start a conversation before taking over.");
      const res = await fetch(on ? "/api/owner/takeover" : "/api/owner/resume-ai", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ leadId }),
      });
      if (!res.ok) return ownerAlert("Could not change who is handling this chat.");
      const data = (await res.json()) as { lead: DemoData["lead"]; messages: DemoData["messages"] };
      const st = store.getState();
      st.patch({ ownerTakeover: on, lead: data.lead });
      data.messages.forEach(st.addMessage);
    },
    [store, ownerAlert],
  );

  return { send, simulate, reset, clear, setAutoReply, setTakeover, setCalendarMode };
}
