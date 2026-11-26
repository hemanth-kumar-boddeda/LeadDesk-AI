"use client";

import { motion } from "framer-motion";
import { cn } from "@/lib/utils";

export type OrbState = "idle" | "listening" | "speaking" | "thinking";

/**
 * The small identity disc used as Priya's avatar next to messages: a crisp gradient circle with a
 * glass rim. (The big, audio-reactive version is VoiceOrb.) It only pulses while she is busy.
 */
export function Orb({
  size = 40,
  state = "idle",
  className,
}: {
  size?: number | string;
  state?: OrbState;
  className?: string;
}) {
  const busy = state === "speaking" || state === "thinking";
  return (
    <motion.div
      aria-hidden
      className={cn("relative shrink-0 rounded-full", className)}
      style={{
        width: size,
        height: size,
        background:
          "radial-gradient(circle at 32% 28%, #d9ceff 0%, #9b7bff 28%, #4a6dff 62%, #17235e 100%)",
        boxShadow: "inset 0 0 0 1px rgba(255,255,255,0.26), 0 4px 14px -4px rgba(74,109,255,0.55)",
      }}
      animate={busy ? { scale: [1, 1.07, 1] } : { scale: 1 }}
      transition={busy ? { duration: 1.1, repeat: Infinity, ease: "easeInOut" } : { duration: 0.2 }}
    />
  );
}
