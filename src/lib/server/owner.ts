import "server-only";
import { DateTime } from "luxon";
import { advance } from "@/lib/domain/leads";
import { toUtcIso } from "@/lib/domain/time";
import { audit, newId, type Db, type Lead, type OwnerNotification } from "./db";

const DEDUPE_WINDOW_MIN = 2;

/**
 * Adds an owner notification (dashboard + toast). Repeats of the same event for the same lead
 * within a short window are collapsed, so create_booking and an explicit notify_owner call
 * never double-notify. No email/SMS is sent.
 */
export function notifyOwner(
  db: Db,
  now: DateTime,
  n: {
    leadId?: string;
    eventType: string;
    title: string;
    message: string;
    tone?: OwnerNotification["tone"];
  },
): { notification: OwnerNotification; deduplicated: boolean } {
  const recent = db.notifications.findLast(
    (x) =>
      x.leadId === n.leadId &&
      x.eventType === n.eventType &&
      now.diff(DateTime.fromISO(x.at), "minutes").minutes < DEDUPE_WINDOW_MIN,
  );
  if (recent) return { notification: recent, deduplicated: true };
  const notification: OwnerNotification = {
    id: newId(),
    leadId: n.leadId,
    eventType: n.eventType,
    title: n.title,
    message: n.message,
    tone: n.tone ?? "info",
    at: toUtcIso(now),
    read: false,
  };
  db.notifications.push(notification);
  audit(db, now, "owner.notified", { leadId: n.leadId, detail: n.eventType });
  return { notification, deduplicated: false };
}

export function addSystemMessage(lead: Lead, now: DateTime, text: string) {
  lead.messages.push({ id: newId(), role: "system", text, at: toUtcIso(now) });
}

/** Marks the lead Needs Human, pauses AI replies and alerts the owner. */
export function escalate(db: Db, now: DateTime, lead: Lead, reason: string, urgency: string) {
  if (lead.status !== "needs_human") lead.statusBeforeHuman = lead.status;
  lead.status = advance(lead.status, "needs_human");
  lead.aiPaused = true;
  lead.updatedAt = toUtcIso(now);
  addSystemMessage(lead, now, "Conversation handed to the SmileCare team");
  audit(db, now, "lead.escalated", { leadId: lead.id, detail: `${urgency}: ${reason}` });
  return notifyOwner(db, now, {
    leadId: lead.id,
    eventType: "escalation",
    title:
      urgency === "emergency" || urgency === "high"
        ? "Urgent: patient needs a human"
        : "Patient needs a human",
    message: reason,
    tone: "danger",
  });
}

/** Owner hands the conversation back to the AI. */
export function resumeAi(db: Db, now: DateTime, lead: Lead) {
  lead.aiPaused = false;
  if (lead.status === "needs_human") lead.status = lead.statusBeforeHuman ?? "qualified";
  lead.updatedAt = toUtcIso(now);
  addSystemMessage(lead, now, "AI front desk resumed");
  audit(db, now, "lead.ai_resumed", { leadId: lead.id });
}

/** Owner joins the chat: AI stops replying to this lead until resumed. */
export function takeOver(db: Db, now: DateTime, lead: Lead) {
  if (lead.aiPaused) return;
  lead.aiPaused = true;
  lead.updatedAt = toUtcIso(now);
  addSystemMessage(lead, now, "SmileCare team joined the chat");
  audit(db, now, "lead.owner_takeover", { leadId: lead.id });
}

export function ownerMessage(db: Db, now: DateTime, lead: Lead, text: string) {
  const m = { id: newId(), role: "owner" as const, text, at: toUtcIso(now) };
  lead.messages.push(m);
  lead.updatedAt = m.at;
  audit(db, now, "owner.message", { leadId: lead.id });
  return m;
}
