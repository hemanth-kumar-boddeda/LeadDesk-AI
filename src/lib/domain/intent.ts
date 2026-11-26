import { DateTime } from "luxon";
import { CLINIC_TZ } from "./time";

interface Offered {
  startsAt: string;
  label: string;
}

const ORDINALS: [RegExp, (n: number) => number][] = [
  [/\b(first|1st|earlier|former|earliest)\b/, () => 0],
  [/\b(second|2nd)\b/, () => 1],
  [/\b(third|3rd)\b/, () => 2],
  [/\b(last|later|latter|latest)\b/, (n) => n - 1],
];

/**
 * Which of the offered slots did the customer pick? Handles "4:30 PM works", "4.30", "430",
 * "12 noon", "the second one" and "the later one".
 * Returns null when the text matches no slot or more than one.
 */
export function extractSlotChoice(text: string, offered: Offered[]): Offered | null {
  if (offered.length === 0) return null;
  const t = text.toLowerCase();

  const local = offered.map((o) => ({ o, dt: DateTime.fromISO(o.startsAt).setZone(CLINIC_TZ) }));
  const byTime: Offered[] = [];
  if (/\bnoon\b/.test(t))
    byTime.push(...local.filter((x) => x.dt.hour === 12 && x.dt.minute === 0).map((x) => x.o));

  for (const m of t.matchAll(
    /\b(\d{1,2})(?:[:.](\d{2})|(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?(?!\d)/g,
  )) {
    const hour = Number(m[1]);
    const min = m[2] ?? m[3];
    const mer = m[4]?.replace(/\./g, "");
    if (hour < 1 || hour > 23) continue;
    for (const { o, dt } of local) {
      const h12 = dt.hour % 12 || 12;
      const hourOk = mer
        ? dt.hour === (hour % 12) + (mer === "pm" ? 12 : 0)
        : hour === dt.hour || hour === h12;
      // no minutes spoken ("4 PM") means on the hour, so it never matches a 4:30 slot
      const minOk = min ? Number(min) === dt.minute : dt.minute === 0;
      if (hourOk && minOk && !byTime.includes(o)) byTime.push(o);
    }
  }
  if (byTime.length === 1) return byTime[0]!;
  if (byTime.length > 1) return null;

  for (const [re, pick] of ORDINALS) if (re.test(t)) return offered[pick(offered.length)] ?? null;
  return null;
}
