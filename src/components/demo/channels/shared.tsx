"use client";

import { useEffect, useRef } from "react";
import { useDemo } from "@/lib/demo/store";

export interface ChannelProps {
  onSend: (text: string) => void;
  disabled?: boolean;
}

/** Thread state every channel simulator reads: the same conversation shown in different clothes. */
export function useThread() {
  const messages = useDemo((s) => s.messages);
  const typing = useDemo((s) => s.aiTyping);
  const busy = useDemo((s) => s.busy);
  return { messages, typing, busy };
}

/** Keeps the newest message in view as the thread grows. */
export function useStickToBottom(deps: unknown[]) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.scrollIntoView({ behavior: "smooth", block: "end" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return ref;
}
