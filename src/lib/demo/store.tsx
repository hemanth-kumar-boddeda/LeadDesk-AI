"use client";

import { createContext, useContext, useState, type ReactNode } from "react";
import { createStore, useStore, type StoreApi } from "zustand";
import type { Scenario } from "./script";
import type { ChatMessage, DemoData, Notice, TraceStep } from "./types";

export interface DemoUi {
  leadId?: string;
  scenario: Scenario;
  busy: boolean;
  cinematic: boolean;
  controlsOpen: boolean;
  sound: boolean;
  aiAutoReply: boolean;
  ownerTakeover: boolean;
  /** True once Google Calendar is connected (M7). */
  googleAvailable: boolean;
  /** Set when a booking lands; drives the brief success glow. */
  celebrateAt?: number;
}

export interface DemoState extends DemoData, DemoUi {
  patch: (p: Partial<DemoData & DemoUi>) => void;
  addMessage: (m: ChatMessage) => void;
  /** Insert a step, or update it in place when the id already exists. */
  upsertTrace: (s: TraceStep) => void;
  pushNotice: (n: Notice) => void;
  dismissNotice: (id: string) => void;
  replaceAll: (d: DemoData) => void;
}

const createDemoStore = (initial: DemoData) =>
  createStore<DemoState>()((set) => ({
    ...initial,
    busy: false,
    scenario: "booking",
    cinematic: false,
    controlsOpen: false,
    sound: false,
    aiAutoReply: true,
    ownerTakeover: false,
    googleAvailable: Boolean(initial.calendar.connected),
    patch: (p) => set(p),
    addMessage: (m) =>
      set((s) => (s.messages.some((x) => x.id === m.id) ? s : { messages: [...s.messages, m] })),
    upsertTrace: (step) =>
      set((s) => {
        const i = s.trace.findIndex((t) => t.id === step.id);
        if (i === -1) return { trace: [...s.trace, step] };
        const trace = [...s.trace];
        trace[i] = step;
        return { trace };
      }),
    pushNotice: (n) =>
      set((s) => (s.notices.some((x) => x.id === n.id) ? s : { notices: [...s.notices, n] })),
    dismissNotice: (id) => set((s) => ({ notices: s.notices.filter((n) => n.id !== id) })),
    replaceAll: (d) => set(d),
  }));

// Per-request store (not a module singleton) so SSR never shares state between visitors.
const DemoStoreContext = createContext<StoreApi<DemoState> | null>(null);

export function DemoStoreProvider({
  initial,
  children,
}: {
  initial: DemoData;
  children: ReactNode;
}) {
  const [store] = useState(() => createDemoStore(initial));
  return <DemoStoreContext.Provider value={store}>{children}</DemoStoreContext.Provider>;
}

export function useDemoStore(): StoreApi<DemoState> {
  const store = useContext(DemoStoreContext);
  if (!store) throw new Error("useDemoStore must be used inside DemoStoreProvider");
  return store;
}

export function useDemo<T>(selector: (s: DemoState) => T): T {
  const store = useContext(DemoStoreContext);
  if (!store) throw new Error("useDemo must be used inside DemoStoreProvider");
  return useStore(store, selector);
}
