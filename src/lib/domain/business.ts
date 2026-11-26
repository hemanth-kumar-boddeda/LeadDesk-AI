import type { Service, ServiceId } from "./types";

export const BUSINESS = {
  name: "SmileCare Dental",
  location: "Road No. 12, Banjara Hills, Hyderabad, Telangana",
  timezone: "Asia/Kolkata",
  phone: "+91 40 4000 1234",
  bufferMin: 15,
  slotGridMin: 30,
  /** Luxon weekday: 1 = Monday ... 7 = Sunday. null = closed. */
  hours: {
    1: { open: "10:00", close: "20:00" },
    2: { open: "10:00", close: "20:00" },
    3: { open: "10:00", close: "20:00" },
    4: { open: "10:00", close: "20:00" },
    5: { open: "10:00", close: "20:00" },
    6: { open: "10:00", close: "20:00" },
    7: null,
  } as Record<number, { open: string; close: string } | null>,
  cancellationPolicy:
    "Free cancellation or rescheduling up to 4 hours before the appointment. Late cancellations may incur a ₹200 fee.",
  faqs: [
    {
      q: "Do you accept walk-ins?",
      a: "We prefer appointments, but walk-ins are seen if a chair is free.",
    },
    { q: "Is parking available?", a: "Yes, free parking is available in the building basement." },
    { q: "Which payment methods do you accept?", a: "UPI, all major cards and cash." },
    { q: "Do you treat children?", a: "Yes, our dentists see patients aged 4 and above." },
  ],
} as const;

export const SEED_SERVICES: Service[] = [
  { id: "cleaning", name: "Teeth Cleaning", durationMin: 30, priceInr: 999, active: true },
  { id: "consultation", name: "Dental Consultation", durationMin: 20, priceInr: 500, active: true },
  { id: "whitening", name: "Teeth Whitening", durationMin: 45, priceInr: 4999, active: true },
  {
    id: "root-canal-consult",
    name: "Root Canal Consultation",
    durationMin: 30,
    priceInr: 800,
    active: true,
  },
];

/** Case-insensitive match on id or name, tolerant of "teeth cleaning" / "cleaning". */
export function findService(services: Service[], query: string): Service | undefined {
  const q = query.trim().toLowerCase();
  if (!q) return undefined;
  return (
    services.find((s) => s.id === q || s.name.toLowerCase() === q) ??
    services.find((s) => s.name.toLowerCase().includes(q) || q.includes(s.name.toLowerCase()))
  );
}

export function getService(services: Service[], id: ServiceId): Service | undefined {
  return services.find((s) => s.id === id);
}
