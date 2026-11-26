"use client";

import { Camera, Globe, MessageCircle, Phone } from "lucide-react";
import { cn } from "@/lib/utils";
import { useDemo } from "@/lib/demo/store";
import { useAgent } from "@/lib/demo/use-agent";
import { MOOD_LABEL } from "@/lib/domain/leads";
import type { Channel } from "@/lib/demo/types";
import { CallPanel } from "./live-call";
import { InstagramSim } from "./channels/instagram";
import { WebsiteSim } from "./channels/website";
import { WhatsAppSim } from "./channels/whatsapp";

const CHANNELS: { id: Channel; label: string; Icon: typeof Globe }[] = [
  { id: "whatsapp", label: "WhatsApp", Icon: MessageCircle },
  { id: "website", label: "Website", Icon: Globe },
  { id: "instagram", label: "Instagram", Icon: Camera },
  { id: "phone", label: "Call", Icon: Phone },
];

/** Channel switcher. Chat ↔ call needs a fresh conversation, so that crossing is locked mid-chat. */
export function ChannelTabs() {
  const channel = useDemo((s) => s.channel);
  const hasMessages = useDemo((s) => s.messages.length > 0);
  const patch = useDemo((s) => s.patch);
  return (
    <div className="px-4 pt-4 pb-3" data-dim-cinematic>
      <div
        className="flex gap-1 rounded-full border border-white/[0.07] bg-black/20 p-1"
        role="tablist"
        aria-label="Channel"
      >
        {CHANNELS.map(({ id, label, Icon }) => {
          const locked = hasMessages && (id === "phone") !== (channel === "phone");
          return (
            <button
              key={id}
              role="tab"
              aria-selected={channel === id}
              disabled={locked}
              title={locked ? "Clear the conversation to switch between chat and call" : undefined}
              data-testid={`channel-${id}`}
              onClick={() => patch({ channel: id })}
              className={cn(
                "flex flex-1 items-center justify-center gap-1.5 rounded-full py-2 text-[13px] font-medium transition-[color,background-color] duration-200 disabled:opacity-35",
                channel === id ? "text-ink bg-white" : "text-dim hover:text-bone",
              )}
            >
              <Icon className="size-3.5" />
              {label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Left column: pick a channel, then talk to the AI through a realistic simulator of it. */
export function ChannelSimulator() {
  const channel = useDemo((s) => s.channel);
  const busy = useDemo((s) => s.busy);
  const { send } = useAgent();
  const props = { onSend: (t: string) => void send(t), disabled: busy };
  return (
    <section data-testid="zone-chat" className="glass flex min-h-0 flex-col overflow-hidden">
      <ChannelTabs />
      <MoodChip />
      <div className="mx-3 mb-3 flex min-h-0 flex-1 flex-col overflow-hidden rounded-[22px] border border-white/[0.07]">
        {channel === "whatsapp" && <WhatsAppSim {...props} />}
        {channel === "website" && <WebsiteSim {...props} />}
        {channel === "instagram" && <InstagramSim {...props} />}
        {channel === "phone" && <CallPanel />}
      </div>
    </section>
  );
}

/** Phones stack the cards, so the mood in the lead card is far below the chat: repeat it here. */
function MoodChip() {
  const mood = useDemo((s) => s.lead?.mood);
  if (!mood) return null;
  const tone = {
    negative: "text-danger",
    hesitant: "text-warning",
    neutral: "text-dim",
    positive: "text-success",
  }[mood];
  return (
    <p data-testid="mood-chip" className="mx-3 mb-2 text-[12px] min-[720px]:hidden">
      <span className="text-dim">Patient mood </span>
      <span className={`font-medium ${tone}`}>{MOOD_LABEL[mood]}</span>
    </p>
  );
}
