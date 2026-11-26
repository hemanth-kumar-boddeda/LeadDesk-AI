import { describe, expect, it } from "vitest";
import { SCENARIOS } from "@/lib/demo/script";
import { sentences } from "@/lib/demo/voice";
import { toWav } from "@/lib/server/tts";
import { isValidName } from "@/lib/server/tools";

describe("speech chunking", () => {
  it("keeps a short reply as one request and splits only long ones into sentences", () => {
    expect(sentences("Sure! Tomorrow I have 12:00 PM free. Which works?")).toEqual([
      "Sure! Tomorrow I have 12:00 PM free. Which works?",
    ]);
    expect(sentences("సరే. ఒక్క నిమిషం.")).toEqual(["సరే. ఒక్క నిమిషం."]);
    const long =
      "This is a deliberately long first sentence that keeps going so it passes the limit comfortably. " +
      "Here is the second sentence which is also fairly long and descriptive for the test. " +
      "And a third one.";
    expect(sentences(long)).toHaveLength(3);
  });
});

describe("neural voice audio", () => {
  it("wraps raw 24 kHz PCM in a valid WAV header and passes WAV through", () => {
    const pcm = Buffer.alloc(480);
    const wav = toWav("audio/L16;codec=pcm;rate=24000", pcm);
    expect(wav.subarray(0, 4).toString()).toBe("RIFF");
    expect(wav.subarray(8, 12).toString()).toBe("WAVE");
    expect(wav.readUInt32LE(24)).toBe(24000);
    expect(wav.readUInt32LE(40)).toBe(480);
    expect(wav.length).toBe(44 + 480);
    const already = Buffer.from("RIFF....WAVE");
    expect(toWav("audio/wav", already)).toBe(already);
  });
});

describe("Telugu", () => {
  it("accepts Telugu and Hindi names (combining vowel signs)", () => {
    expect(isValidName("హేమంత్ కుమార్")).toBe(true);
    expect(isValidName("हेमंत कुमार")).toBe(true);
    expect(isValidName("9")).toBe(false);
  });
  it("ships a Telugu caller script", () => {
    expect(SCENARIOS.telugu.lines[0]).toMatch(/[ఀ-౿]/);
    expect(SCENARIOS.telugu.lines.at(-1)).toContain("9876543210");
  });
});

describe("language detection", () => {
  it("tells English, Telugu and Hindi apart by script", async () => {
    const { detectLang } = await import("@/lib/demo/lang");
    expect(detectLang("Hi, do you have teeth cleaning tomorrow?")).toBe("en");
    expect(detectLang("4:30 PM works.")).toBe("en");
    expect(detectLang("నమస్కారం, రేపు అపాయింట్‌మెంట్ ఉందా?")).toBe("te");
    expect(detectLang("नमस्ते, क्या कल अपॉइंटमेंट मिल सकता है?")).toBe("hi");
    // mixed: the dominant script wins, so Telugu-English stays Telugu
    expect(detectLang("సాయంత్రం 4:30 PM బాగుంటుంది")).toBe("te");
    expect(detectLang("")).toBe("en");
  });
  it("ships a Hindi caller script with a mobile number", () => {
    expect(SCENARIOS.hindi.lines[0]).toMatch(/[ऀ-ॿ]/);
    expect(SCENARIOS.hindi.lines.at(-1)).toContain("9876543210");
  });
});
