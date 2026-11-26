import { leadAction } from "@/lib/server/lead-route";
import { takeOver } from "@/lib/server/owner";

export const runtime = "nodejs";

export const POST = (req: Request) =>
  leadAction(req, {}, (db, now, lead) => takeOver(db, now, lead));
