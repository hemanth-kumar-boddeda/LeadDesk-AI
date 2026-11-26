import "server-only";
import { z } from "zod";

export const serviceFields = {
  name: z.string().trim().min(2).max(60),
  durationMin: z.number().int().min(10).max(240).multipleOf(5),
  priceInr: z.number().int().min(0).max(1_000_000),
  active: z.boolean(),
};

export const slugify = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40) || "service";
