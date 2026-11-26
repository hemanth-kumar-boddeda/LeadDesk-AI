"use client";

import { AnimatePresence, motion } from "framer-motion";
import { SendHorizontal, X } from "lucide-react";
import { useState } from "react";
import { cn } from "@/lib/utils";
import { clinicTimeLabel } from "@/lib/domain/time";
import { Orb } from "../orb";
import { useStickToBottom, useThread, type ChannelProps } from "./shared";

const ease = [0.23, 1, 0.32, 1] as const;
const CHIPS = ["Check teeth whitening price", "Book cleaning tomorrow", "Emergency toothache"];

/** An embedded clinic web-chat widget floating over a stylised SmileCare page. */
export function WebsiteSim({ onSend, disabled }: ChannelProps) {
  const { messages, typing } = useThread();
  const [draft, setDraft] = useState("");
  const end = useStickToBottom([messages.length, typing]);

  const send = (text: string) => {
    const t = text.trim();
    if (!t || disabled) return;
    setDraft("");
    onSend(t);
  };

  return (
    <div
      className="relative flex min-h-0 flex-1 flex-col overflow-hidden bg-[#0a0f20]"
      data-channel="website"
    >
      {/* the clinic page behind the widget */}
      <div className="pointer-events-none absolute inset-0" aria-hidden>
        <div className="absolute -top-24 -right-16 size-72 rounded-full bg-[#4f46e5]/25 blur-3xl" />
        <div className="absolute bottom-10 -left-16 size-64 rounded-full bg-[#22d3ee]/12 blur-3xl" />
      </div>
      <nav className="relative flex items-center gap-4 border-b border-white/[0.06] px-4 py-3 text-[13px] text-[#c4cbe0]">
        <span className="text-bone flex items-center gap-1.5 text-[15px] font-semibold tracking-tight">
          <span className="grid size-6 place-items-center rounded-md bg-white text-[13px] font-bold text-[#0a0f20]">
            S
          </span>
          SmileCare
        </span>
        <span className="ml-auto hidden gap-4 sm:flex">
          <span>Treatments</span>
          <span>Pricing</span>
          <span>Contact</span>
        </span>
        <span className="bg-indigo ml-auto rounded-full px-3 py-1 text-[12px] font-medium text-white sm:ml-0">
          Book now
        </span>
      </nav>
      <div className="relative px-5 pt-4 pb-2">
        <p className="text-bone text-[22px] leading-tight font-semibold tracking-[-0.02em] text-balance">
          Healthy smiles, booked in seconds.
        </p>
        <p className="mt-1 text-[13px] text-[#8b93a7]">
          Banjara Hills, Hyderabad · Mon–Sat 10 AM–8 PM
        </p>
      </div>

      {/* chat widget */}
      <div className="relative mx-3 mt-2 mb-3 flex min-h-0 flex-1 flex-col overflow-hidden rounded-[26px] border border-white/10 bg-[#0d1226]/85 shadow-[0_30px_70px_-20px_rgba(0,0,0,0.8)] backdrop-blur-xl">
        <header className="relative flex items-center gap-3 border-b border-white/[0.06] px-4 py-2">
          <Orb size={44} state={typing ? "thinking" : "idle"} />
          <div className="min-w-0 flex-1">
            <p className="text-bone text-[16px] font-semibold">Priya · SmileCare Dental</p>
            <p className="flex items-center gap-1.5 text-[12.5px] text-[#8b93a7]">
              <span className="bg-success size-1.5 rounded-full shadow-[0_0_8px_rgba(34,197,94,0.8)]" />
              Replies instantly
            </p>
          </div>
          <X className="size-4 text-[#8b93a7]" aria-hidden />
        </header>

        <div
          className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto px-4 py-3"
          data-testid="chat-thread"
        >
          {messages.length === 0 && !typing && (
            <motion.p
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              className="text-bone max-w-[85%] rounded-[18px] rounded-bl-[6px] bg-white/[0.06] px-3.5 py-2.5 text-[15px]"
            >
              Hi! I&apos;m Priya from SmileCare. Ask me about treatments, prices or booking a time.
            </motion.p>
          )}
          {messages.map((m) =>
            m.role === "system" ? (
              <p key={m.id} className="text-warning mx-auto text-[12.5px] font-medium">
                {m.text}
              </p>
            ) : (
              <motion.div
                key={m.id}
                layout="position"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.25, ease }}
                className={cn("flex flex-col", m.role === "customer" ? "items-end" : "items-start")}
              >
                <p
                  className={cn(
                    "max-w-[86%] px-3.5 py-2.5 text-[15px] leading-[1.4] text-pretty",
                    m.role === "customer"
                      ? "bg-indigo rounded-[18px] rounded-br-[6px] text-white"
                      : "text-bone rounded-[18px] rounded-bl-[6px] bg-white/[0.07]",
                  )}
                >
                  {m.text}
                </p>
                <span className="mt-0.5 px-1 text-[11px] text-[#6b7390] tabular-nums">
                  {clinicTimeLabel(m.at)}
                </span>
              </motion.div>
            ),
          )}
          <AnimatePresence>
            {typing && (
              <motion.div
                key="typing"
                data-testid="typing-indicator"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="flex w-fit gap-1 rounded-[18px] rounded-bl-[6px] bg-white/[0.07] px-4 py-3.5"
              >
                {[0, 1, 2].map((i) => (
                  <motion.span
                    key={i}
                    className="size-1.5 rounded-full bg-[#8b93a7]"
                    animate={{ opacity: [0.3, 1, 0.3] }}
                    transition={{ duration: 1, repeat: Infinity, delay: i * 0.15 }}
                  />
                ))}
              </motion.div>
            )}
          </AnimatePresence>
          <div ref={end} />
        </div>

        <div className="px-3 pb-3">
          <div className="no-scrollbar mb-2 flex gap-2 overflow-x-auto pb-0.5">
            {CHIPS.map((c) => (
              <button
                key={c}
                type="button"
                disabled={disabled}
                data-testid="quick-reply"
                onClick={() => send(c)}
                className="text-bone shrink-0 rounded-full border border-white/10 bg-white/[0.05] px-3 py-1.5 text-[13px] transition-[transform,background-color] duration-150 hover:bg-white/[0.1] active:scale-[0.97] disabled:opacity-40"
              >
                {c}
              </button>
            ))}
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              send(draft);
            }}
            className="focus-within:ring-indigo/50 flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.06] py-1.5 pr-1.5 pl-4 focus-within:ring-2"
          >
            <input
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="Type your message…"
              aria-label="Message"
              data-testid="chat-input"
              className="text-bone h-9 min-w-0 flex-1 bg-transparent text-[15px] placeholder:text-[#6b7390] focus:outline-none"
            />
            <button
              type="submit"
              aria-label="Send"
              data-testid="chat-send"
              disabled={!draft.trim() || disabled}
              className="bg-indigo grid size-9 shrink-0 place-items-center rounded-full text-white transition-transform duration-150 active:scale-[0.94] disabled:opacity-40"
            >
              <SendHorizontal className="size-4" />
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
