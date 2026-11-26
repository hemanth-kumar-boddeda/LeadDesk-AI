/**
 * Turns chat text into something a speech voice reads naturally:
 * "₹999" → "999 rupees", "9876543210" → "9 8 7 6 5 4 3 2 1 0", "—" → pause, no stray symbols.
 */
export function speakable(text: string): string {
  return text
    .replace(/₹\s?([\d,]+)/g, (_, n: string) => `${n.replace(/,/g, "")} rupees`)
    .replace(/\b\d{6,}\b/g, (d) => d.split("").join(" "))
    .replace(/\s*[—–]\s*/g, ", ")
    .replace(/[*_#`>]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}
