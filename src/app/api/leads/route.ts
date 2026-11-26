import { readDb } from "@/lib/server/db";
import { channelSchema } from "@/lib/server/http";
import { leadRows } from "@/lib/server/dashboard";
import { z } from "zod";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const statusSchema = z.enum(["new", "qualified", "booked", "needs_human"]);

/** Lead list for the owner. ?status= and ?channel= filter. */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const status = statusSchema.safeParse(url.searchParams.get("status") ?? undefined);
  const channel = channelSchema.safeParse(url.searchParams.get("channel") ?? undefined);
  return Response.json({
    leads: leadRows(await readDb(), {
      status: status.success ? status.data : undefined,
      channel: channel.success ? channel.data : undefined,
    }),
  });
}
