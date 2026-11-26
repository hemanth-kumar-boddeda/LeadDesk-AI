/** Seeded ids are "cleaning", "consultation", "whitening", "root-canal-consult"; owners can add more. */
export type ServiceId = string;

export interface Service {
  id: ServiceId;
  name: string;
  durationMin: number;
  priceInr: number;
  active: boolean;
}

/** All instants are UTC ISO strings. Display conversion happens in the UI. */
export interface Appointment {
  id: string;
  serviceId: ServiceId;
  startsAt: string;
  endsAt: string;
  customerName: string;
  customerPhone: string;
  status: "confirmed" | "cancelled";
  source: "seed" | "leaddesk" | "owner";
  leadId?: string;
  notes?: string;
  /** Set when the appointment is mirrored to Google Calendar. */
  googleEventId?: string;
  /** Last Google sync failure, shown to the owner; the local booking still stands. */
  googleSyncError?: string;
}

/** Staff time that is not an appointment. No buffer is applied around blocks. */
export interface Block {
  id: string;
  startsAt: string;
  endsAt: string;
  label: string;
}

export interface Slot {
  startsAt: string;
  endsAt: string;
  /** e.g. "4:30 PM" in clinic time */
  label: string;
}
