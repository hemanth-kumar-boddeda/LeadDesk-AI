import type { Slot } from "@/lib/domain/types";

export type ToolName =
  | "get_business_info"
  | "check_availability"
  | "create_booking"
  | "notify_owner"
  | "record_customer_sentiment"
  | "escalate_to_human";

export type TraceStatus = "running" | "complete" | "waiting" | "failed";

export interface TraceStep {
  id: string;
  label: string;
  tool?: ToolName;
  status: TraceStatus;
  at: string;
}

export type Channel = "website" | "whatsapp" | "instagram" | "phone";

export const CHANNEL_NAME: Record<Channel, string> = {
  website: "Website",
  whatsapp: "WhatsApp",
  instagram: "Instagram",
  phone: "Phone call",
};
import type { Concern, LeadStatus, Mood } from "@/lib/domain/leads";
export type { LeadStatus };

export interface ChatMessage {
  id: string;
  role: "customer" | "ai" | "owner" | "system";
  text: string;
  at: string;
}

export interface LeadView {
  id?: string;
  name?: string;
  phone?: string;
  service?: string;
  intent?: string;
  urgency?: "Low" | "Normal" | "High";
  moodStart?: Mood;
  mood?: Mood;
  concerns?: Concern[];
  status: LeadStatus;
}

export interface AvailabilityView {
  dateLabel?: string;
  durationMin?: number;
  slots: Slot[];
  selected?: string;
  state: "idle" | "checking" | "awaiting" | "selected" | "confirmed" | "none";
}

export interface CalendarEvent {
  id: string;
  title: string;
  startsAt: string;
  endsAt: string;
  kind: "appointment" | "block" | "new";
}

export interface CalendarView {
  dayLabel: string;
  /** Clinic-day opening and closing instants (UTC ISO) for the timeline axis. */
  opensAt: string;
  closesAt: string;
  mode: "demo" | "google";
  /** Google Calendar is connected (the owner can switch demo mode off). */
  connected?: boolean;
  events: CalendarEvent[];
}

export interface Notice {
  id: string;
  title: string;
  body: string;
  at: string;
  tone: "success" | "danger" | "info";
}

export interface DemoData {
  channel: Channel;
  messages: ChatMessage[];
  aiTyping: boolean;
  trace: TraceStep[];
  lead: LeadView;
  availability: AvailabilityView;
  calendar: CalendarView;
  notices: Notice[];
}
