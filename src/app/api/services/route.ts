import { z } from "zod";
import { clinicNow } from "@/lib/domain/time";
import { audit, readDb, withDb } from "@/lib/server/db";
import { jsonError, parseJson } from "@/lib/server/http";
import { serviceFields, slugify } from "@/lib/server/services";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return Response.json({ services: (await readDb()).services });
}

const Body = z.strictObject({ ...serviceFields, active: serviceFields.active.default(true) });

export async function POST(req: Request) {
  const body = await parseJson(req, Body);
  if (!body.ok) return body.res;
  const created = await withDb((db) => {
    if (db.services.some((s) => s.name.toLowerCase() === body.data.name.toLowerCase())) return null;
    let id = slugify(body.data.name);
    for (let n = 2; db.services.some((s) => s.id === id); n++)
      id = `${slugify(body.data.name)}-${n}`;
    const service = { id, ...body.data };
    db.services.push(service);
    audit(db, clinicNow(), "service.created", { detail: id });
    return service;
  });
  return created
    ? Response.json({ service: created }, { status: 201 })
    : jsonError(409, "duplicate_service", "A service with that name already exists.");
}
