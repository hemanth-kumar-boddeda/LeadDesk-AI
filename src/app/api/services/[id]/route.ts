import { z } from "zod";
import { clinicNow } from "@/lib/domain/time";
import { audit, withDb } from "@/lib/server/db";
import { jsonError, parseJson } from "@/lib/server/http";
import { serviceFields } from "@/lib/server/services";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Edit or archive (active: false). Services are never deleted: past bookings reference them. */
const Body = z
  .strictObject(serviceFields)
  .partial()
  .refine((b) => Object.keys(b).length > 0, "Nothing to update.");

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = await parseJson(req, Body);
  if (!body.ok) return body.res;
  const result = await withDb((db) => {
    const service = db.services.find((s) => s.id === id);
    if (!service) return "missing" as const;
    if (
      body.data.name &&
      db.services.some((s) => s.id !== id && s.name.toLowerCase() === body.data.name!.toLowerCase())
    )
      return "duplicate" as const;
    if (
      body.data.active === false &&
      db.services.filter((s) => s.active && s.id !== id).length === 0
    )
      return "last" as const;
    Object.assign(service, body.data);
    audit(db, clinicNow(), body.data.active === false ? "service.archived" : "service.updated", {
      detail: id,
    });
    return service;
  });
  if (result === "missing") return jsonError(404, "not_found", "Service not found.");
  if (result === "duplicate")
    return jsonError(409, "duplicate_service", "A service with that name already exists.");
  if (result === "last")
    return jsonError(409, "last_active_service", "Keep at least one active service.");
  return Response.json({ service: result });
}
