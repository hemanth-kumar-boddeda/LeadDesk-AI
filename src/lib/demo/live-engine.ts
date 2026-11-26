"use client";

import { GoogleGenAI, type LiveServerMessage, type Session } from "@google/genai";

/**
 * Browser side of a live voice call. Streams the microphone to Gemini Live and plays the reply as
 * it arrives, so the caller talks directly to Priya: no record-then-send steps, and speaking over
 * her stops her at once. The token comes from our server and carries the persona and tools.
 */

export interface ToolCall {
  id: string;
  name: string;
  args: Record<string, unknown>;
}
export interface ToolResponse {
  id: string;
  name: string;
  response: Record<string, unknown>;
}

export interface LiveHandlers {
  /** the caller's words so far; `final` once Priya starts answering */
  onUser(text: string, final: boolean): void;
  /** Priya's words so far; `final` at the end of her turn or when she is interrupted */
  onAi(text: string, final: boolean): void;
  onToolCalls(calls: ToolCall[]): Promise<ToolResponse[]>;
  onClose(reason: string): void;
  onError(message: string): void;
}

export interface LiveHandle {
  stop(): void;
  setMuted(muted: boolean): void;
  setSpeaker(on: boolean): void;
  /** 32 normalised magnitudes (0..1) of what the microphone hears / what Priya is saying */
  micLevels(): Float32Array;
  outLevels(): Float32Array;
  isSpeaking(): boolean;
}

const IN_RATE = 16000;
const OUT_RATE = 24000;

function toBase64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

function fromBase64(b64: string): Uint8Array {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

function levelsOf(
  an: AnalyserNode,
  scratch: Uint8Array<ArrayBuffer>,
  out: Float32Array,
): Float32Array {
  an.getByteFrequencyData(scratch);
  // speech lives in the low part of the spectrum; spread it across the 32 outputs
  const usable = Math.floor(scratch.length * 0.6);
  for (let i = 0; i < out.length; i++) {
    const a = Math.floor((i / out.length) * usable);
    const b = Math.max(a + 1, Math.floor(((i + 1) / out.length) * usable));
    let sum = 0;
    for (let j = a; j < b; j++) sum += scratch[j]!;
    out[i] = Math.min(1, Math.pow(sum / (b - a) / 255, 0.85) * 1.35);
  }
  return out;
}

export async function startLive(opts: {
  token: string;
  model: string;
  handlers: LiveHandlers;
}): Promise<LiveHandle> {
  const { handlers } = opts;

  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        channelCount: 1,
      },
    });
  } catch (e) {
    throw new Error((e as Error).name === "NotAllowedError" ? "not-allowed" : (e as Error).message);
  }

  // ---- microphone → Gemini (16 kHz mono PCM)
  const inCtx = new AudioContext({ sampleRate: IN_RATE });
  const micSrc = inCtx.createMediaStreamSource(stream);
  const micAn = inCtx.createAnalyser();
  micAn.fftSize = 256;
  micAn.smoothingTimeConstant = 0.6;
  micSrc.connect(micAn);
  // ponytail: ScriptProcessor is deprecated but works everywhere; move to an AudioWorklet if Chrome removes it.
  const proc = inCtx.createScriptProcessor(2048, 1, 1);
  micSrc.connect(proc);
  proc.connect(inCtx.destination); // outputs silence; needed so the node keeps running

  // ---- Gemini → speakers (24 kHz mono PCM, scheduled back to back)
  const outCtx = new AudioContext({ sampleRate: OUT_RATE });
  const outAn = outCtx.createAnalyser();
  outAn.fftSize = 256;
  outAn.smoothingTimeConstant = 0.55;
  const gain = outCtx.createGain();
  outAn.connect(gain).connect(outCtx.destination);
  await Promise.all([outCtx.resume(), inCtx.resume()]);

  let session: Session | null = null;
  let ready = false;
  let muted = false;
  let closed = false;
  let nextTime = 0;
  const playing = new Set<AudioBufferSourceNode>();
  let userBuf = "";
  let aiBuf = "";

  const micScratch = new Uint8Array(new ArrayBuffer(micAn.frequencyBinCount));
  const outScratch = new Uint8Array(new ArrayBuffer(outAn.frequencyBinCount));
  const micOut = new Float32Array(32);
  const outOut = new Float32Array(32);

  proc.onaudioprocess = (e) => {
    if (!ready || muted || closed || !session) return;
    const f = e.inputBuffer.getChannelData(0);
    const pcm = new Int16Array(f.length);
    for (let i = 0; i < f.length; i++) {
      const v = Math.max(-1, Math.min(1, f[i]!));
      pcm[i] = v < 0 ? v * 0x8000 : v * 0x7fff;
    }
    try {
      session.sendRealtimeInput({
        audio: {
          data: toBase64(new Uint8Array(pcm.buffer)),
          mimeType: `audio/pcm;rate=${IN_RATE}`,
        },
      });
    } catch {
      /* the socket closed; onclose reports it */
    }
  };

  const playChunk = (b64: string) => {
    const bytes = fromBase64(b64);
    const pcm = new Int16Array(bytes.buffer, bytes.byteOffset, Math.floor(bytes.byteLength / 2));
    const buf = outCtx.createBuffer(1, pcm.length, OUT_RATE);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < pcm.length; i++) ch[i] = pcm[i]! / 0x8000;
    const src = outCtx.createBufferSource();
    src.buffer = buf;
    src.connect(outAn);
    nextTime = Math.max(nextTime, outCtx.currentTime + 0.04);
    src.start(nextTime);
    nextTime += buf.duration;
    playing.add(src);
    src.onended = () => playing.delete(src);
  };

  const stopPlayback = () => {
    for (const s of playing) {
      try {
        s.stop();
      } catch {
        /* already stopped */
      }
    }
    playing.clear();
    nextTime = 0;
  };

  const flushUser = () => {
    if (userBuf.trim()) handlers.onUser(userBuf.trim(), true);
    userBuf = "";
  };
  const flushAi = () => {
    if (aiBuf.trim()) handlers.onAi(aiBuf.trim(), true);
    aiBuf = "";
  };

  const onMessage = async (m: LiveServerMessage) => {
    const sc = m.serverContent;
    if (sc?.inputTranscription?.text) {
      if (aiBuf) flushAi(); // the caller spoke over Priya
      userBuf += sc.inputTranscription.text;
      handlers.onUser(userBuf.trim(), false);
    }
    for (const p of sc?.modelTurn?.parts ?? []) {
      if (p.inlineData?.data) {
        flushUser();
        playChunk(p.inlineData.data);
      }
    }
    if (sc?.outputTranscription?.text) {
      flushUser();
      aiBuf += sc.outputTranscription.text;
      handlers.onAi(aiBuf.trim(), false);
    }
    if (sc?.interrupted) {
      stopPlayback();
      flushAi();
    }
    if (sc?.turnComplete) flushAi();

    if (m.toolCall?.functionCalls?.length) {
      flushUser();
      const calls: ToolCall[] = m.toolCall.functionCalls.map((f) => ({
        id: f.id ?? "",
        name: f.name ?? "",
        args: (f.args ?? {}) as Record<string, unknown>,
      }));
      let responses: ToolResponse[];
      try {
        responses = await handlers.onToolCalls(calls);
      } catch {
        responses = calls.map((c) => ({
          id: c.id,
          name: c.name,
          response: { error: "tool_failed" },
        }));
      }
      try {
        session?.sendToolResponse({ functionResponses: responses });
      } catch {
        /* closed */
      }
    }
  };

  const ai = new GoogleGenAI({ apiKey: opts.token, httpOptions: { apiVersion: "v1alpha" } });
  try {
    session = await ai.live.connect({
      model: opts.model,
      callbacks: {
        onopen: () => {
          ready = true;
        },
        onmessage: (m) => void onMessage(m),
        onerror: (e) => handlers.onError((e as ErrorEvent)?.message || "Connection error"),
        onclose: (e) => {
          if (closed) return;
          closed = true;
          handlers.onClose((e as CloseEvent)?.reason || "The call ended.");
        },
      },
    });
  } catch (e) {
    stream.getTracks().forEach((t) => t.stop());
    void inCtx.close();
    void outCtx.close();
    throw e;
  }
  ready = true;

  // Priya opens the call herself. This line is a cue for her, not something the caller says.
  session.sendClientContent({
    turns: [{ role: "user", parts: [{ text: "(The caller has just connected.)" }] }],
    turnComplete: true,
  });

  return {
    stop() {
      if (closed && !session) return;
      closed = true;
      ready = false;
      stopPlayback();
      try {
        session?.close();
      } catch {
        /* already closed */
      }
      session = null;
      proc.disconnect();
      micSrc.disconnect();
      stream.getTracks().forEach((t) => t.stop());
      void inCtx.close();
      void outCtx.close();
    },
    setMuted(m) {
      muted = m;
    },
    setSpeaker(on) {
      gain.gain.value = on ? 1 : 0;
    },
    micLevels: () => levelsOf(micAn, micScratch, micOut),
    outLevels: () => levelsOf(outAn, outScratch, outOut),
    isSpeaking: () => playing.size > 0 && outCtx.currentTime < nextTime - 0.03,
  };
}
