import { beforeEach, describe, expect, it } from "vitest";
import { GET as listLeads } from "@/app/api/leads/route";
import { PATCH as patchService } from "@/app/api/services/[id]/route";
import { GET as listServices, POST as createService } from "@/app/api/services/route";
import { readDb } from "@/lib/server/db";
import { runTool } from "@/lib/server/tools";
import { newLeadCtx, withTempDb } from "./helpers";

withTempDb();
beforeEach(() => {
  process.env.TRACE_STEP_DELAY_MS = "0";
});

const json = (method: string, body: unknown) => ({
  method,
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});
const patch = (id: string, body: unknown) =>
  patchService(new Request(`http://x/api/services/${id}`, json("PATCH", body)), {
    params: Promise.resolve({ id }),
  });

describe("services API", () => {
  it("creates, edits and archives services, and the AI stops offering archived ones", async () => {
    const created = await createService(
      new Request(
        "http://x/api/services",
        json("POST", { name: "Braces Consultation", durationMin: 40, priceInr: 1500 }),
      ),
    );
    expect(created.status).toBe(201);
    const { service } = (await created.json()) as { service: { id: string } };
    expect(service.id).toBe("braces-consultation");

    expect(
      (
        await createService(
          new Request(
            "http://x",
            json("POST", { name: "braces consultation", durationMin: 40, priceInr: 1 }),
          ),
        )
      ).status,
    ).toBe(409);
    expect(
      (
        await createService(
          new Request("http://x", json("POST", { name: "X", durationMin: 7, priceInr: -1 })),
        )
      ).status,
    ).toBe(400);

    expect((await patch("braces-consultation", { priceInr: 1800 })).status).toBe(200);
    const ctx = await newLeadCtx();
    expect(
      await runTool(
        "check_availability",
        { service_name: "Braces Consultation", requested_date: "tomorrow" },
        ctx,
      ),
    ).toMatchObject({ ok: true, data: { price_inr: 1800, duration_min: 40 } });

    expect((await patch("braces-consultation", { active: false })).status).toBe(200);
    expect(
      await runTool(
        "check_availability",
        { service_name: "Braces Consultation", requested_date: "tomorrow" },
        ctx,
      ),
    ).toMatchObject({ ok: false, error: "unknown_service" });
    const info = await runTool("get_business_info", {}, ctx);
    expect(JSON.stringify(info)).not.toContain("Braces");

    const all = (await (await listServices()).json()) as {
      services: { id: string; active: boolean }[];
    };
    expect(all.services.find((s) => s.id === "braces-consultation")?.active).toBe(false);
  });

  it("refuses unknown ids, empty edits and archiving the last active service", async () => {
    expect((await patch("nope", { priceInr: 1 })).status).toBe(404);
    expect((await patch("cleaning", {})).status).toBe(400);
    for (const id of ["consultation", "whitening", "root-canal-consult"])
      await patch(id, { active: false });
    expect((await patch("cleaning", { active: false })).status).toBe(409);
  });
});

describe("leads API", () => {
  it("lists leads with service, status, appointment and last message, and filters", async () => {
    const booked = await newLeadCtx();
    await runTool(
      "create_booking",
      {
        service_name: "Teeth Cleaning",
        starts_at: "2026-11-27T11:00:00Z",
        customer_name: "Hemanth Kumar",
        customer_phone: "9876543210",
      },
      booked,
    );
    await newLeadCtx(); // a second, still-new lead

    const all = (await (await listLeads(new Request("http://x/api/leads"))).json()) as {
      leads: Record<string, unknown>[];
    };
    expect(all.leads).toHaveLength(2);
    expect(all.leads.find((l) => l.id === booked.leadId)).toMatchObject({
      name: "Hemanth Kumar",
      service: "Teeth Cleaning",
      status: "booked",
      appointmentAt: "2026-11-27T11:00:00Z",
      channel: "whatsapp",
    });

    const onlyBooked = (await (
      await listLeads(new Request("http://x/api/leads?status=booked"))
    ).json()) as { leads: unknown[] };
    expect(onlyBooked.leads).toHaveLength(1);
    const insta = (await (
      await listLeads(new Request("http://x/api/leads?channel=instagram"))
    ).json()) as { leads: unknown[] };
    expect(insta.leads).toHaveLength(0);
    expect((await readDb()).leads).toHaveLength(2);
  });
});
