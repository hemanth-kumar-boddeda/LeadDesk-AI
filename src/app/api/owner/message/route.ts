import { z } from "zod";
import { leadAction } from "@/lib/server/lead-route";
import { ownerMessage, takeOver } from "@/lib/server/owner";

export const runtime = "nodejs";

/** Owner replies manually. Sending a message also takes the chat over from the AI. */
export const POST = (req: Request) =>
  leadAction(req, { text: z.string().trim().min(1).max(1000) }, (db, now, lead, body) => {
    takeOver(db, now, lead);
    return ownerMessage(db, now, lead, body.text);
  });
