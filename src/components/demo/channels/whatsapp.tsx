"use client";

import { AnimatePresence, motion } from "framer-motion";
import {
  BadgeCheck,
  CheckCheck,
  MoreVertical,
  Paperclip,
  Phone,
  SendHorizontal,
  Smile,
  Video,
  Mic,
} from "lucide-react";
import { useState } from "react";
import { cn } from "@/lib/utils";
import { clinicTimeLabel } from "@/lib/domain/time";
import { Orb } from "../orb";
import { useStickToBottom, useThread, type ChannelProps } from "./shared";

const ease = [0.23, 1, 0.32, 1] as const;

/** WhatsApp dark mode: #0B141A wallpaper, #202C33 incoming, #005C4B outgoing, blue ticks. */
export function WhatsAppSim({ onSend, disabled }: ChannelProps) {
  const { messages, typing } = useThread();
  const [draft, setDraft] = useState("");
  const end = useStickToBottom([messages.length, typing]);

  const send = () => {
    const t = draft.trim();
    if (!t || disabled) return;
    setDraft("");
    onSend(t);
  };

  return (
    <div
      className="flex min-h-0 flex-1 flex-col overflow-hidden bg-[#0B141A]"
      data-channel="whatsapp"
    >
      <header className="flex items-center gap-3 bg-[#202C33] px-3 py-2.5">
        <Orb size={38} />
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1 truncate text-[16px] font-medium text-[#E9EDEF]">
            SmileCare Dental
            <BadgeCheck
              className="size-4 shrink-0 fill-[#00A884] text-[#202C33]"
              aria-label="Verified business"
            />
          </p>
          <AnimatePresence mode="wait" initial={false}>
            <motion.p
              key={typing ? "typing" : "online"}
              initial={{ opacity: 0, y: 3 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.15 }}
              className={cn("text-[12.5px]", typing ? "text-[#00A884]" : "text-[#8696A0]")}
            >
              {typing ? "typing…" : "online"}
            </motion.p>
          </AnimatePresence>
        </div>
        <Video className="size-5 text-[#AEBAC1]" />
        <Phone className="size-[18px] text-[#AEBAC1]" />
        <MoreVertical className="size-5 text-[#AEBAC1]" />
      </header>

      <div
        className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto px-3 py-3"
        data-testid="chat-thread"
        style={{
          backgroundColor: "#0B141A",
          backgroundImage:
            "radial-gradient(rgba(255,255,255,0.035) 1px, transparent 1.5px), radial-gradient(rgba(255,255,255,0.025) 1px, transparent 1.5px)",
          backgroundSize: "22px 22px, 22px 22px",
          backgroundPosition: "0 0, 11px 11px",
        }}
      >
        <p className="mx-auto mb-1 rounded-lg bg-[#182229] px-3 py-1 text-[11.5px] tracking-wide text-[#8696A0] uppercase">
          Today
        </p>
        <p className="mx-auto mb-2 max-w-[17rem] rounded-lg bg-[#182229] px-3 py-1.5 text-center text-[11.5px] text-[#FFD279]">
          Messages are end-to-end encrypted.
        </p>
        {messages.map((m) => {
          if (m.role === "system") {
            return (
              <p
                key={m.id}
                className="mx-auto rounded-lg bg-[#182229] px-3 py-1 text-[12px] text-[#FFD279]"
              >
                {m.text}
              </p>
            );
          }
          const mine = m.role === "customer";
          return (
            <motion.div
              key={m.id}
              layout="position"
              initial={{ opacity: 0, y: 8, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{ duration: 0.22, ease }}
              className={cn("flex", mine ? "justify-end" : "justify-start")}
            >
              <div
                className={cn(
                  "relative max-w-[82%] px-2.5 py-1.5 text-[15px] leading-[1.35] text-[#E9EDEF] shadow-[0_1px_0.5px_rgba(0,0,0,0.3)]",
                  mine
                    ? "rounded-lg rounded-tr-none bg-[#005C4B]"
                    : "rounded-lg rounded-tl-none bg-[#202C33]",
                )}
              >
                {m.role === "owner" && (
                  <p className="mb-0.5 text-[12px] font-medium text-[#FFD279]">Clinic team</p>
                )}
                <span className="whitespace-pre-wrap">{m.text}</span>
                <span className="float-right mt-1.5 ml-3 flex items-center gap-1 text-[11px] text-[#ffffff99] tabular-nums">
                  {clinicTimeLabel(m.at).toLowerCase()}
                  {mine && <CheckCheck className="size-4 text-[#53BDEB]" aria-label="Read" />}
                </span>
              </div>
            </motion.div>
          );
        })}
        <AnimatePresence>
          {typing && (
            <motion.div
              key="typing"
              data-testid="typing-indicator"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              className="flex justify-start"
            >
              <div className="flex gap-1 rounded-lg rounded-tl-none bg-[#202C33] px-3.5 py-3">
                {[0, 1, 2].map((i) => (
                  <motion.span
                    key={i}
                    className="size-1.5 rounded-full bg-[#8696A0]"
                    animate={{ opacity: [0.35, 1, 0.35], y: [0, -2, 0] }}
                    transition={{ duration: 0.9, repeat: Infinity, delay: i * 0.15 }}
                  />
                ))}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
        <div ref={end} />
      </div>

      <form
        className="flex items-end gap-2 bg-[#0B141A] px-2 py-2"
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        <div className="flex min-h-11 flex-1 items-center gap-2 rounded-full bg-[#202C33] px-3">
          <Smile className="size-6 shrink-0 text-[#8696A0]" />
          <input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Message"
            aria-label="Message"
            data-testid="chat-input"
            className="h-11 min-w-0 flex-1 bg-transparent text-[15.5px] text-[#E9EDEF] placeholder:text-[#8696A0] focus:outline-none"
          />
          <Paperclip className="size-5 shrink-0 -rotate-45 text-[#8696A0]" />
        </div>
        <button
          type={draft.trim() ? "submit" : "button"}
          aria-label={draft.trim() ? "Send" : "Voice message"}
          data-testid="chat-send"
          disabled={Boolean(draft.trim()) && disabled}
          className="grid size-11 shrink-0 place-items-center rounded-full bg-[#00A884] text-[#0B141A] transition-transform duration-150 active:scale-[0.94] disabled:opacity-50"
        >
          {draft.trim() ? <SendHorizontal className="size-5" /> : <Mic className="size-5" />}
        </button>
      </form>
    </div>
  );
}
