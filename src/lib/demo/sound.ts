"use client";

/**
 * Optional sound layer, synthesised with Web Audio (no audio files).
 * Off by default; the AudioContext is only created after the user turns sound on.
 */
export type Cue = "tick" | "pulse" | "ratchet" | "chime";

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let ambience: AudioNode[] = [];

function noiseBuffer(c: AudioContext, seconds = 2) {
  const buf = c.createBuffer(1, c.sampleRate * seconds, c.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  return buf;
}

function env(g: GainNode, t: number, peak: number, attack: number, decay: number) {
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
}

function startAmbience(c: AudioContext, out: AudioNode) {
  // Low room tone: brown-ish noise through a low-pass.
  const room = c.createBufferSource();
  room.buffer = noiseBuffer(c, 4);
  room.loop = true;
  const roomLp = c.createBiquadFilter();
  roomLp.type = "lowpass";
  roomLp.frequency.value = 180;
  const roomG = c.createGain();
  roomG.gain.value = 0.05;
  room.connect(roomLp).connect(roomG).connect(out);

  // Subtle wind: band-passed noise whose centre drifts slowly.
  const wind = c.createBufferSource();
  wind.buffer = noiseBuffer(c, 4);
  wind.loop = true;
  const bp = c.createBiquadFilter();
  bp.type = "bandpass";
  bp.frequency.value = 600;
  bp.Q.value = 0.7;
  const lfo = c.createOscillator();
  lfo.frequency.value = 0.07;
  const lfoG = c.createGain();
  lfoG.gain.value = 300;
  lfo.connect(lfoG).connect(bp.frequency);
  const windG = c.createGain();
  windG.gain.value = 0.012;
  wind.connect(bp).connect(windG).connect(out);

  room.start();
  wind.start();
  lfo.start();
  ambience = [room, wind, lfo];
}

export async function enableSound(): Promise<void> {
  if (!ctx) {
    ctx = new AudioContext();
    master = ctx.createGain();
    master.gain.value = 0.8;
    master.connect(ctx.destination);
  }
  await ctx.resume();
  if (ambience.length === 0) startAmbience(ctx, master!);
}

export function disableSound(): void {
  ambience.forEach((n) => (n as AudioScheduledSourceNode).stop?.());
  ambience = [];
  void ctx?.suspend();
}

export function play(cue: Cue): void {
  if (!ctx || !master || ctx.state !== "running") return;
  const c = ctx;
  const t = c.currentTime;
  const g = c.createGain();
  g.connect(master);

  if (cue === "tick") {
    // soft UI tick
    const o = c.createOscillator();
    o.type = "sine";
    o.frequency.setValueAtTime(1800, t);
    o.frequency.exponentialRampToValueAtTime(900, t + 0.05);
    env(g, t, 0.12, 0.003, 0.07);
    o.connect(g);
    o.start(t);
    o.stop(t + 0.1);
  } else if (cue === "pulse") {
    // low synth pulse when the agent starts thinking
    const o = c.createOscillator();
    o.type = "triangle";
    o.frequency.setValueAtTime(82, t);
    const lp = c.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 400;
    env(g, t, 0.22, 0.08, 0.7);
    o.connect(lp).connect(g);
    o.start(t);
    o.stop(t + 0.9);
  } else if (cue === "ratchet") {
    // mechanical ratchet: three fast filtered noise clicks
    const lp = c.createBiquadFilter();
    lp.type = "bandpass";
    lp.frequency.value = 3200;
    lp.Q.value = 3;
    lp.connect(g);
    g.gain.value = 0.35;
    for (let i = 0; i < 3; i++) {
      const s = c.createBufferSource();
      s.buffer = noiseBuffer(c, 0.02);
      const cg = c.createGain();
      env(cg, t + i * 0.035, 0.6 - i * 0.15, 0.001, 0.015);
      s.connect(cg).connect(lp);
      s.start(t + i * 0.035);
    }
  } else {
    // soft confirmation chime: two sine partials, a fifth apart
    [880, 1318.5].forEach((f, i) => {
      const o = c.createOscillator();
      o.type = "sine";
      o.frequency.value = f;
      const pg = c.createGain();
      env(pg, t + i * 0.09, 0.14, 0.01, 1.2);
      o.connect(pg).connect(g);
      o.start(t + i * 0.09);
      o.stop(t + 1.5);
    });
    g.gain.value = 1;
  }
}
