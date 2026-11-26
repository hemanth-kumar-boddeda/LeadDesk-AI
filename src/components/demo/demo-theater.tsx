"use client";

import { useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { DemoStoreProvider, useDemo } from "@/lib/demo/store";
import type { DemoData } from "@/lib/demo/types";
import { AgentTrace } from "./agent-trace";
import { ChannelSimulator } from "./channel-simulator";
import { DemoControls } from "./demo-controls";
import { IntelPanel } from "./intel-panel";
import { OwnerToasts } from "./owner-toasts";

const TABS = ["Call", "AI at work", "Lead & calendar"];

function Theater() {
  const cinematic = useDemo((s) => s.cinematic);
  const main = useRef<HTMLElement>(null);
  const [tab, setTab] = useState(0);
  const go = (i: number) =>
    main.current?.scrollTo({ left: i * main.current.clientWidth, behavior: "smooth" });
  return (
    <>
      <div className="aurora" aria-hidden>
        <i />
        <i />
        <i />
      </div>
      <nav className="phone-tabs" aria-label="Demo sections">
        {TABS.map((t, i) => (
          <button key={t} type="button" aria-current={tab === i} onClick={() => go(i)}>
            {t}
          </button>
        ))}
      </nav>
      <main
        ref={main}
        onScroll={(e) =>
          setTab(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth))
        }
        data-cinematic={cinematic || undefined}
        className={cn("theater", cinematic && "cinematic")}
      >
        <ChannelSimulator />
        <AgentTrace />
        <IntelPanel />
      </main>
      <OwnerToasts />
      <DemoControls />
    </>
  );
}

export function DemoTheater({ initial }: { initial: DemoData }) {
  return (
    <DemoStoreProvider initial={initial}>
      <Theater />
    </DemoStoreProvider>
  );
}
