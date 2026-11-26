export type Lang = "en" | "te" | "hi";

/** BCP-47 tags used for browser speech voices. */
export const LANG_TAG: Record<Lang, string> = { en: "en-IN", te: "te-IN", hi: "hi-IN" };

/** Which language is this text written in? Decided by script, which is unambiguous for Telugu and Hindi. */
export function detectLang(text: string): Lang {
  const te = (text.match(/[ఀ-౿]/g) ?? []).length;
  const hi = (text.match(/[ऀ-ॿ]/g) ?? []).length;
  if (te === 0 && hi === 0) return "en";
  return te >= hi ? "te" : "hi";
}
