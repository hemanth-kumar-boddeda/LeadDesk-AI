export type LeadStatus = "new" | "qualified" | "booked" | "needs_human";

const RANK: Record<Exclude<LeadStatus, "needs_human">, number> = {
  new: 0,
  qualified: 1,
  booked: 2,
};

/**
 * Pipeline only moves forward (New → Qualified → Booked). Any lead can be handed to a human;
 * a human-held lead only leaves that state when the owner resumes the AI (see resumeStatus).
 */
export function canTransition(from: LeadStatus, to: LeadStatus): boolean {
  if (from === to) return false;
  if (to === "needs_human") return true;
  if (from === "needs_human") return false;
  return RANK[to] > RANK[from];
}

/** Returns the new status, or the current one when the move is not allowed. */
export function advance(from: LeadStatus, to: LeadStatus): LeadStatus {
  return canTransition(from, to) ? to : from;
}

export type Mood = "negative" | "hesitant" | "neutral" | "positive";
export const CONCERNS = ["price", "anxiety", "time", "trust", "other"] as const;
export type Concern = (typeof CONCERNS)[number];
export const CONCERN_LABEL: Record<Concern, string> = {
  price: "Price",
  anxiety: "Anxiety",
  time: "Time",
  trust: "Trust",
  other: "Other",
};
export const MOOD_LABEL: Record<Mood, string> = {
  negative: "Negative",
  hesitant: "Hesitant",
  neutral: "Neutral",
  positive: "Positive",
};
