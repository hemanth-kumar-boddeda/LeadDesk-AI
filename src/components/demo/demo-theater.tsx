"use client";

import { cn } from "@/lib/utils";
import { DemoStoreProvider, useDemo } from "@/lib/demo/store";
import type { DemoData } from "@/lib/demo/types";
import { AgentTrace } from "./agent-trace";
import { ChannelSimulator } from "./channel-simulator";
import { DemoControls } from "./demo-controls";
import { IntelPanel } from "./intel-panel";
import { OwnerToasts } from "./owner-toasts";

function Theater() {
  const cinematic = useDemo((s) => s.cinematic);
  return (
    <>
      <div className="aurora" aria-hidden>
        <i />
        <i />
        <i />
      </div>
      <main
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
