"use client";

import { AnimatePresence, motion } from "framer-motion";
import { useEffect } from "react";
import { AlertTriangle, BellRing, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { clinicTimeLabel } from "@/lib/domain/time";
import { useDemo } from "@/lib/demo/store";

export function OwnerToasts() {
  const notices = useDemo((s) => s.notices);
  const dismiss = useDemo((s) => s.dismissNotice);
  const newest = notices.at(-1);

  // Success toasts leave after 5s so the final frame shows the full lead card; alerts stay.
  useEffect(() => {
    if (!newest || newest.tone === "danger") return;
    const t = setTimeout(() => dismiss(newest.id), 5000);
    return () => clearTimeout(t);
  }, [newest, dismiss]);
  return (
    <div
      className="pointer-events-none fixed top-5 right-5 z-50 flex w-[min(22rem,calc(100vw-2.5rem))] flex-col gap-2"
      aria-live="polite"
    >
      <AnimatePresence>
        {notices.slice(-3).map((n) => (
          <motion.div
            key={n.id}
            data-testid="owner-notification"
            initial={{ opacity: 0, x: 40, y: -10 }}
            animate={{ opacity: 1, x: 0, y: 0 }}
            exit={{ opacity: 0, x: 40 }}
            transition={{ type: "spring", stiffness: 340, damping: 28 }}
            className={cn(
              "bg-elevated/95 pointer-events-auto flex gap-3 rounded-2xl border p-4 shadow-2xl backdrop-blur",
              n.tone === "danger"
                ? "border-danger/50"
                : n.tone === "success"
                  ? "border-success/40"
                  : "border-line",
            )}
          >
            <span
              className={cn(
                "grid size-9 shrink-0 place-items-center rounded-full",
                n.tone === "danger" ? "bg-danger/15 text-danger" : "bg-success/15 text-success",
              )}
            >
              {n.tone === "danger" ? (
                <AlertTriangle className="size-4" />
              ) : (
                <BellRing className="size-4" />
              )}
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-bone flex items-center justify-between gap-2 text-[15px]">
                {n.title}
                <span className="text-dim font-mono text-[10px]">
                  Owner · {clinicTimeLabel(n.at)}
                </span>
              </p>
              <p className="text-dim mt-0.5 text-sm">{n.body}</p>
            </div>
            <button
              onClick={() => dismiss(n.id)}
              aria-label="Dismiss"
              className="text-dim hover:text-bone self-start"
            >
              <X className="size-4" />
            </button>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}
