"use client";

import { AnimatePresence, motion } from "framer-motion";
import {
  Camera,
  ChevronLeft,
  Heart,
  Image as ImageIcon,
  Info,
  Mic,
  Phone,
  Video,
} from "lucide-react";
import { useState } from "react";
import { cn } from "@/lib/utils";
import { Orb } from "../orb";
import { useStickToBottom, useThread, type ChannelProps } from "./shared";

const GRADIENT = "linear-gradient(135deg, #7c3aed 0%, #4f6bff 100%)";

function Avatar({ size }: { size: number }) {
  return (
    <span
      className="relative inline-grid shrink-0 place-items-center rounded-full p-[2px]"
      style={{ background: "linear-gradient(45deg,#f9a825,#e1306c,#7c3aed)" }}
    >
      <span className="grid place-items-center rounded-full bg-black p-[2px]">
        <Orb size={size} />
      </span>
    </span>
  );
}

/** Instagram Direct, dark: pure black, gradient outgoing bubbles, double-tap hearts. */
export function InstagramSim({ onSend, disabled }: ChannelProps) {
  const { messages, typing } = useThread();
  const [draft, setDraft] = useState("");
  const [hearts, setHearts] = useState<Record<string, boolean>>({});
  const end = useStickToBottom([messages.length, typing]);

  const send = () => {
    const t = draft.trim();
    if (!t || disabled) return;
    setDraft("");
    onSend(t);
  };
  const lastCustomer = messages.findLast((m) => m.role === "customer");
  const seen = lastCustomer && messages.some((m) => m.role === "ai" && m.at >= lastCustomer.at);

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-black" data-channel="instagram">
      <header className="flex items-center gap-3 px-3 py-2.5">
        <ChevronLeft className="size-7 text-white" />
        <Avatar size={30} />
        <div className="min-w-0 flex-1 leading-tight">
          <p className="truncate text-[15px] font-semibold text-white">SmileCare Dental</p>
          <p className="truncate text-[12px] text-[#a8a8a8]">@smilecaredental</p>
        </div>
        <Phone className="size-[22px] text-white" />
        <Video className="size-6 text-white" />
        <Info className="size-6 text-white" aria-label="Info" />
      </header>

      <div
        className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto px-3 pb-2"
        data-testid="chat-thread"
      >
        <div className="flex flex-col items-center gap-1 py-5 text-center">
          <Avatar size={72} />
          <p className="mt-2 text-[17px] font-semibold text-white">SmileCare Dental</p>
          <p className="text-[13px] text-[#a8a8a8]">Dental Clinic · smilecaredental</p>
          <button
            type="button"
            className="mt-2 rounded-lg bg-[#262626] px-4 py-1.5 text-[13px] font-semibold text-white"
          >
            View Profile
          </button>
        </div>

        {messages.map((m) => {
          if (m.role === "system") {
            return (
              <p key={m.id} className="my-1 text-center text-[12px] text-[#a8a8a8]">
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
              transition={{ duration: 0.22, ease: [0.23, 1, 0.32, 1] }}
              className={cn("flex items-end gap-2", mine && "justify-end")}
            >
              {!mine && <Orb size={26} className="mb-0.5" />}
              <div
                className="relative max-w-[78%]"
                onDoubleClick={() => setHearts((h) => ({ ...h, [m.id]: !h[m.id] }))}
              >
                <p
                  className={cn(
                    "rounded-[22px] px-3.5 py-2 text-[15px] leading-[1.35] text-white select-none",
                    mine ? "" : "bg-[#262626]",
                  )}
                  style={mine ? { background: GRADIENT } : undefined}
                >
                  {m.text}
                </p>
                <AnimatePresence>
                  {hearts[m.id] && (
                    <motion.span
                      initial={{ scale: 0, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      exit={{ scale: 0, opacity: 0 }}
                      transition={{ type: "spring", stiffness: 500, damping: 18 }}
                      className={cn(
                        "absolute -bottom-2.5 grid size-[22px] place-items-center rounded-full bg-black ring-2 ring-black",
                        mine ? "right-3" : "left-3",
                      )}
                      data-testid="ig-heart"
                    >
                      <Heart className="size-4 fill-[#ff3040] text-[#ff3040]" />
                    </motion.span>
                  )}
                </AnimatePresence>
              </div>
            </motion.div>
          );
        })}
        <AnimatePresence>
          {typing && (
            <motion.div
              key="typing"
              data-testid="typing-indicator"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="flex items-end gap-2"
            >
              <Orb size={26} state="thinking" />
              <div className="flex gap-1 rounded-[22px] bg-[#262626] px-4 py-3.5">
                {[0, 1, 2].map((i) => (
                  <motion.span
                    key={i}
                    className="size-1.5 rounded-full bg-[#a8a8a8]"
                    animate={{ opacity: [0.3, 1, 0.3] }}
                    transition={{ duration: 1, repeat: Infinity, delay: i * 0.15 }}
                  />
                ))}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
        {seen && !typing && <p className="mt-0.5 text-right text-[11.5px] text-[#a8a8a8]">Seen</p>}
        <div ref={end} />
      </div>

      <form
        className="px-3 pt-1 pb-3"
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        <div className="flex items-center gap-2 rounded-full border border-[#363636] py-1.5 pr-3 pl-1.5">
          <span
            className="grid size-9 shrink-0 place-items-center rounded-full"
            style={{ background: GRADIENT }}
          >
            <Camera className="size-5 text-white" />
          </span>
          <input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Message..."
            aria-label="Message"
            data-testid="chat-input"
            className="h-9 min-w-0 flex-1 bg-transparent text-[15px] text-white placeholder:text-[#a8a8a8] focus:outline-none"
          />
          {draft.trim() ? (
            <button
              type="submit"
              data-testid="chat-send"
              disabled={disabled}
              className="text-[15px] font-semibold text-[#4f8cff] disabled:opacity-40"
            >
              Send
            </button>
          ) : (
            <span className="flex items-center gap-3 text-white">
              <Mic className="size-[22px]" />
              <ImageIcon className="size-[22px]" />
              <Heart className="size-[22px]" />
            </span>
          )}
        </div>
      </form>
    </div>
  );
}
