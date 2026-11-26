"use client";

import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";
import type { OrbState } from "./orb";

const BARS = 72;

/**
 * The voice made visible: a crisp luminous disc inside a ring of frequency bars that follow the
 * real audio (the caller's mic while they speak, Priya's voice while she does). It is a signal
 * display, not a blob: the disc stays round, only the ring moves.
 */
export function VoiceOrb({
  size = 220,
  state = "idle",
  getLevels,
  className,
}: {
  size?: number | string;
  state?: OrbState;
  /** live frequency magnitudes in 0..1; when absent the ring is driven by a gentle simulation */
  getLevels?: () => Float32Array | null;
  className?: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const live = useRef({ state, getLevels });
  live.current = { state, getLevels };

  useEffect(() => {
    const el = canvas.current;
    const host = box.current;
    if (!el || !host) return;
    const ctx = el.getContext("2d");
    if (!ctx) return;

    let S = 0;
    const fit = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      S = host.clientWidth;
      el.width = Math.round(S * dpr);
      el.height = Math.round(S * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(host);

    const smooth = new Float32Array(BARS);
    let level = 0;
    let raf = 0;
    const t0 = performance.now();

    const draw = (now: number) => {
      const t = (now - t0) / 1000;
      const { state: st, getLevels: get } = live.current;
      const real = get?.() ?? null;
      const c = S / 2;
      const r0 = S * 0.205;
      const ringR = S * 0.3;

      // target magnitude per bar, mirrored left/right so the ring reads as a symmetric waveform
      let sum = 0;
      for (let i = 0; i < BARS; i++) {
        const k = i < BARS / 2 ? i : BARS - 1 - i;
        let target: number;
        if (real && real.length && (st === "speaking" || st === "listening")) {
          target =
            real[Math.min(real.length - 1, Math.floor((k / (BARS / 2)) * real.length * 0.7))]!;
        } else if (st === "speaking") {
          target =
            0.2 + 0.55 * Math.abs(Math.sin(t * 5.2 + k * 0.55) * Math.sin(t * 2.1 + k * 0.23));
        } else if (st === "listening") {
          target = 0.1 + 0.16 * Math.abs(Math.sin(t * 2.6 + k * 0.7));
        } else if (st === "thinking") {
          target = 0.05;
        } else {
          target = 0.05 + 0.03 * Math.sin(t * 1.4 + k * 0.5);
        }
        smooth[i] = smooth[i]! + (target - smooth[i]!) * (st === "speaking" ? 0.32 : 0.18);
        sum += smooth[i]!;
      }
      level += (sum / BARS - level) * 0.15;

      ctx.clearRect(0, 0, S, S);

      // soft halo behind everything
      const halo = ctx.createRadialGradient(c, c, r0 * 0.6, c, c, S * 0.5);
      halo.addColorStop(0, `rgba(99,102,241,${0.2 + level * 0.5})`);
      halo.addColorStop(0.6, `rgba(61,123,255,${0.05 + level * 0.12})`);
      halo.addColorStop(1, "rgba(61,123,255,0)");
      ctx.fillStyle = halo;
      ctx.fillRect(0, 0, S, S);

      // two hairline rings that breathe with the level
      ctx.lineWidth = 1;
      for (const [k, a] of [
        [1.3, 0.07],
        [1.52, 0.04],
      ] as const) {
        ctx.strokeStyle = `rgba(190,205,255,${a + level * 0.1})`;
        ctx.beginPath();
        ctx.arc(c, c, S * 0.3 * k * (1 + level * 0.025), 0, Math.PI * 2);
        ctx.stroke();
      }

      // spectrum ring
      ctx.lineCap = "round";
      ctx.lineWidth = Math.max(2, S * 0.0125);
      const spin = st === "thinking" ? t * 1.1 : t * 0.08;
      for (let i = 0; i < BARS; i++) {
        const a = (i / BARS) * Math.PI * 2 - Math.PI / 2 + spin * 0.0;
        const len = S * 0.014 + smooth[i]! * S * 0.115;
        const x1 = c + Math.cos(a) * ringR;
        const y1 = c + Math.sin(a) * ringR;
        const x2 = c + Math.cos(a) * (ringR + len);
        const y2 = c + Math.sin(a) * (ringR + len);
        // cyan at the top, blue to the sides, violet at the bottom
        const hue = 188 + 82 * (0.5 - 0.5 * Math.cos(a + Math.PI / 2));
        let alpha = 0.55 + smooth[i]! * 0.7;
        if (st === "thinking") {
          const head = (spin % (Math.PI * 2)) - Math.PI / 2;
          const d = Math.abs(((a - head + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
          alpha = 0.2 + Math.max(0, 1 - d / 1.1) * 0.8;
        }
        ctx.strokeStyle = `hsla(${hue},95%,68%,${Math.min(alpha, 1)})`;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
      }

      // the disc: crisp, round, lit from the top left
      const breathe = 1 + Math.sin(t * 1.3) * 0.012 + level * 0.07;
      const r = r0 * breathe;
      const body = ctx.createRadialGradient(c - r * 0.35, c - r * 0.4, r * 0.1, c, c, r * 1.15);
      body.addColorStop(0, "#d9ceff");
      body.addColorStop(0.28, "#9b7bff");
      body.addColorStop(0.62, "#4a6dff");
      body.addColorStop(1, "#17235e");
      ctx.fillStyle = body;
      ctx.beginPath();
      ctx.arc(c, c, r, 0, Math.PI * 2);
      ctx.fill();

      // glass rim and a sharp, small specular
      ctx.strokeStyle = "rgba(255,255,255,0.28)";
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.arc(c, c, r - 0.6, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = "rgba(255,255,255,0.5)";
      ctx.lineWidth = Math.max(1.5, S * 0.008);
      ctx.beginPath();
      ctx.arc(c, c, r * 0.8, Math.PI * 1.12, Math.PI * 1.42);
      ctx.stroke();

      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, []);

  return (
    <div
      ref={box}
      className={cn("relative shrink-0", className)}
      style={{ width: size, height: size }}
      aria-hidden
    >
      <canvas ref={canvas} className="absolute inset-0 size-full" />
    </div>
  );
}
