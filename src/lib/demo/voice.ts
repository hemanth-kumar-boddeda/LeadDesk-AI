"use client";

import { speakable } from "./speakable";

/**
 * Browser voice layer for the phone-call demo. Speech recognition is Chrome's built-in
 * (webkit)SpeechRecognition, which streams audio to the browser vendor's servers; speech output
 * is the OS voices via speechSynthesis. Nothing here touches our server except the text.
 */

type Recognition = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult:
    | ((e: {
        resultIndex: number;
        results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>;
      }) => void)
    | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
};

function RecognitionCtor(): (new () => Recognition) | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    SpeechRecognition?: new () => Recognition;
    webkitSpeechRecognition?: new () => Recognition;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export const canListen = () => RecognitionCtor() !== null;
export const canSpeak = () => typeof window !== "undefined" && "speechSynthesis" in window;

/** Listens for one utterance. Resolves with the final text ("" if nothing was heard). */
export function listenOnce(
  onInterim: (text: string) => void,
  lang = "en-IN",
): { result: Promise<string>; stop: () => void } {
  const Ctor = RecognitionCtor();
  if (!Ctor)
    return {
      result: Promise.reject(new Error("Speech recognition is not supported in this browser.")),
      stop: () => {},
    };
  const rec = new Ctor();
  rec.lang = lang;
  rec.interimResults = true;
  rec.continuous = false;
  let final = "";
  const result = new Promise<string>((resolve, reject) => {
    rec.onresult = (e) => {
      let interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i]!;
        if (r.isFinal) final += r[0].transcript;
        else interim += r[0].transcript;
      }
      onInterim((final + interim).trim());
    };
    rec.onerror = (e) =>
      e.error === "no-speech" || e.error === "aborted" ? resolve("") : reject(new Error(e.error));
    rec.onend = () => resolve(final.trim());
  });
  rec.start();
  return { result, stop: () => rec.stop() };
}

export type VoiceRole = "receptionist" | "caller";

function pickVoice(role: VoiceRole): SpeechSynthesisVoice | undefined {
  const voices = window.speechSynthesis.getVoices();
  const en = voices.filter((v) => v.lang.toLowerCase().startsWith("en"));
  const india = en.filter((v) => /en[-_]in/i.test(v.lang));
  const pool = india.length >= 2 ? india : en;
  // Receptionist and caller get different voices so the two sides sound distinct.
  const female = pool.find((v) =>
    /female|veena|lekha|isha|samantha|google uk english female|aria|zira/i.test(v.name),
  );
  const other =
    pool.find(
      (v) => v !== female && /male|rishi|daniel|google uk english male|guy|david/i.test(v.name),
    ) ?? pool.find((v) => v !== female);
  return role === "receptionist" ? (female ?? pool[0]) : (other ?? pool[1] ?? pool[0]);
}

/** Browser voice: the fallback when neural voice is unavailable. */
function speakBrowser(text: string, role: VoiceRole, lang: string): Promise<void> {
  if (!canSpeak()) return Promise.resolve();
  return new Promise((resolve) => {
    const u = new SpeechSynthesisUtterance(text);
    const v = lang.startsWith("en")
      ? pickVoice(role)
      : window.speechSynthesis
          .getVoices()
          .find((x) => x.lang.toLowerCase().startsWith(lang.slice(0, 2)));
    if (v) u.voice = v;
    u.lang = v?.lang ?? lang;
    u.rate = 1;
    u.onend = () => resolve();
    u.onerror = () => resolve();
    // some browsers never fire onend; never let a line hold the call hostage
    setTimeout(resolve, 2500 + text.length * 90);
    window.speechSynthesis.speak(u);
  });
}

let current: { audio: HTMLAudioElement; finish: () => void } | null = null;
// Bumped by stopSpeaking(): anything already queued under an older epoch aborts instead of playing on.
let epoch = 0;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function playBlob(blob: Blob): Promise<void> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(blob);
    const audio = new Audio(url);
    const finish = () => {
      URL.revokeObjectURL(url);
      if (current?.audio === audio) current = null;
      resolve();
    };
    current = { audio, finish };
    audio.onended = finish;
    audio.onerror = finish;
    audio.play().catch(finish);
  });
}

/** Chunks to synthesise: the whole reply when short, sentence by sentence when long. */
export function sentences(text: string): string[] {
  // The free voice tier allows very few requests, so a reply is ONE request unless it is long.
  if (text.length <= 170) return [text.trim()].filter(Boolean);
  return text
    .split(/(?<=[.!?।])\s+/)
    .map((x) => x.trim())
    .filter(Boolean);
}

// Free-tier voice quota ran out: skip the neural voice for a minute instead of waiting on retries.
let neuralDownUntil = 0;

/** One neural-voice request with retries: free-tier voice models are often briefly busy. */
async function fetchAudio(text: string, role: VoiceRole): Promise<Blob | null> {
  if (Date.now() < neuralDownUntil) return null;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const r = await fetch("/api/tts", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text, role }),
      });
      if (r.ok) return await r.blob();
      if (r.status === 429) {
        neuralDownUntil = Date.now() + 60_000;
        return null;
      }
      if (r.status < 500) return null;
    } catch {
      /* network blip: retry */
    }
    await sleep(700 * (attempt + 1));
  }
  return null;
}

/**
 * Starts fetching neural audio immediately (one request per chunk, all in parallel) and returns a
 * play() that speaks the chunks in order. If a chunk still fails after retries the rest of the
 * reply is spoken by the browser voice, so the line is never half-missing. play() resolves
 * when the line finishes or is stopped, and does nothing if stopSpeaking() ran meanwhile.
 */
export function prepareSpeech(
  text: string,
  role: VoiceRole,
  lang = "en-IN",
): { play: (onStart?: () => void) => Promise<void> } {
  const clean = speakable(text);
  const chunks = sentences(clean);
  const audio = chunks.map((chunk) => fetchAudio(chunk, role));
  const born = epoch;
  return {
    async play(onStart) {
      if (born !== epoch) return;
      let started = false;
      for (let i = 0; i < chunks.length; i++) {
        const blob = await audio[i]!;
        if (born !== epoch) return;
        if (!started) {
          started = true;
          onStart?.();
        }
        if (blob) await playBlob(blob);
        else {
          await speakBrowser(chunks.slice(i).join(" "), role, lang);
          return;
        }
        if (born !== epoch) return;
      }
    },
  };
}

/** Fetches speech ahead of time so the server caches it and the line starts instantly later. */
export async function warmSpeech(items: { text: string; role: VoiceRole }[]): Promise<void> {
  const queue = [...items];
  const worker = async () => {
    for (let it = queue.shift(); it; it = queue.shift()) {
      await Promise.all(sentences(speakable(it.text)).map((c) => fetchAudio(c, it.role)));
    }
  };
  await Promise.all([worker(), worker()]);
}

/** Speaks text and resolves when it finishes (or is cancelled). */
export function speak(text: string, role: VoiceRole, lang = "en-IN"): Promise<void> {
  return prepareSpeech(text, role, lang).play();
}

export function stopSpeaking() {
  epoch++;
  current?.audio.pause();
  current?.finish();
  if (canSpeak()) window.speechSynthesis.cancel();
}

/** Voices load asynchronously in Chrome; call once early so the first line uses the right voice. */
export function warmVoices() {
  if (canSpeak()) window.speechSynthesis.getVoices();
}

/** Two-tone phone ring, about 2 seconds. Uses its own AudioContext; call from a click. */
export async function ring(times = 2): Promise<void> {
  const ctx = new AudioContext();
  const g = ctx.createGain();
  g.connect(ctx.destination);
  g.gain.value = 0;
  const a = ctx.createOscillator();
  const b = ctx.createOscillator();
  a.frequency.value = 440;
  b.frequency.value = 480;
  a.connect(g);
  b.connect(g);
  const t = ctx.currentTime;
  for (let i = 0; i < times; i++) {
    const s = t + i * 1.1;
    g.gain.setValueAtTime(0.0001, s);
    g.gain.exponentialRampToValueAtTime(0.12, s + 0.03);
    g.gain.setValueAtTime(0.12, s + 0.75);
    g.gain.exponentialRampToValueAtTime(0.0001, s + 0.8);
  }
  a.start(t);
  b.start(t);
  a.stop(t + times * 1.1);
  b.stop(t + times * 1.1);
  await new Promise((r) => setTimeout(r, times * 1100));
  void ctx.close();
}

/* ---------- microphone capture for Gemini transcription ---------- */

export const canRecord = () =>
  typeof navigator !== "undefined" &&
  !!navigator.mediaDevices?.getUserMedia &&
  typeof AudioContext !== "undefined";

function encodeWav(samples: Float32Array, rate: number): Blob {
  const buf = new ArrayBuffer(44 + samples.length * 2);
  const v = new DataView(buf);
  const w = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  w(0, "RIFF");
  v.setUint32(4, 36 + samples.length * 2, true);
  w(8, "WAVE");
  w(12, "fmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  w(36, "data");
  v.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]!));
    v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return new Blob([buf], { type: "audio/wav" });
}

function downsample(input: Float32Array, from: number, to: number): Float32Array {
  if (from === to) return input;
  const ratio = from / to;
  const out = new Float32Array(Math.floor(input.length / ratio));
  for (let i = 0; i < out.length; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(input.length, Math.floor((i + 1) * ratio));
    let sum = 0;
    for (let j = start; j < end; j++) sum += input[j]!;
    out[i] = sum / Math.max(1, end - start);
  }
  return out;
}

/**
 * Records one spoken turn: waits for speech, then stops after a short silence (or when told to).
 * Resolves with 16 kHz mono WAV, or null when nobody spoke. Rejects with "not-allowed" if the
 * microphone is blocked.
 */
export function recordUtterance(onLevel?: (level: number) => void): {
  result: Promise<Blob | null>;
  stop: () => void;
  cancel: () => void;
} {
  let stopNow = () => {};
  let cancelNow = () => {};
  const result = new Promise<Blob | null>((resolve, reject) => {
    navigator.mediaDevices
      .getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })
      .then((stream) => {
        const ctx = new AudioContext();
        const src = ctx.createMediaStreamSource(stream);
        // ponytail: ScriptProcessor is deprecated but universally supported; swap for an
        // AudioWorklet if Chrome ever drops it.
        const proc = ctx.createScriptProcessor(4096, 1, 1);
        const chunks: Float32Array[] = [];
        const THRESHOLD = 0.018;
        const SILENCE_MS = 1000;
        const NO_SPEECH_MS = 9000;
        const MAX_MS = 20000;
        const begun = performance.now();
        let spoke = false;
        let lastVoice = begun;
        let finished = false;

        const finish = (keep: boolean) => {
          if (finished) return;
          finished = true;
          proc.disconnect();
          src.disconnect();
          stream.getTracks().forEach((t) => t.stop());
          const rate = ctx.sampleRate;
          void ctx.close();
          if (!keep || !spoke) return resolve(null);
          const total = chunks.reduce((n, c) => n + c.length, 0);
          const all = new Float32Array(total);
          let o = 0;
          for (const c of chunks) {
            all.set(c, o);
            o += c.length;
          }
          resolve(encodeWav(downsample(all, rate, 16000), 16000));
        };
        stopNow = () => finish(true);
        cancelNow = () => finish(false);

        proc.onaudioprocess = (e) => {
          const data = e.inputBuffer.getChannelData(0);
          let sum = 0;
          for (let i = 0; i < data.length; i++) sum += data[i]! * data[i]!;
          const rms = Math.sqrt(sum / data.length);
          onLevel?.(rms);
          const now = performance.now();
          if (rms > THRESHOLD) {
            spoke = true;
            lastVoice = now;
          }
          // keep a little lead-in before speech starts, then everything until the end
          if (spoke || chunks.length < 3) chunks.push(new Float32Array(data));
          if (chunks.length > 3 && !spoke) chunks.shift();
          if (spoke && now - lastVoice > SILENCE_MS) finish(true);
          else if (!spoke && now - begun > NO_SPEECH_MS) finish(false);
          else if (now - begun > MAX_MS) finish(true);
        };
        src.connect(proc);
        proc.connect(ctx.destination);
      })
      .catch((e: Error) =>
        reject(new Error(e.name === "NotAllowedError" ? "not-allowed" : e.message)),
      );
  });
  return { result, stop: () => stopNow(), cancel: () => cancelNow() };
}

/** Sends a recording to Gemini for transcription. Returns the text in the language spoken. */
export async function transcribeAudio(blob: Blob): Promise<string> {
  const res = await fetch("/api/stt", {
    method: "POST",
    headers: { "content-type": "audio/wav" },
    body: blob,
  });
  if (!res.ok) throw new Error("transcription failed");
  return ((await res.json()) as { text?: string }).text?.trim() ?? "";
}
