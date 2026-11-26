"use client";

import { useMotionValue, useSpring, useTransform } from "framer-motion";
import type { MouseEvent } from "react";

/**
 * Subtle 3D perspective tilt that follows the cursor, with a spring-lifted Z on hover.
 * Spread `style` and `handlers` onto a motion element.
 */
export function useTilt(max = 5, lift = 18) {
  const px = useMotionValue(0.5);
  const py = useMotionValue(0.5);
  const hover = useMotionValue(0);
  const spring = { stiffness: 220, damping: 22, mass: 0.6 };
  const rotateY = useSpring(useTransform(px, [0, 1], [-max, max]), spring);
  const rotateX = useSpring(useTransform(py, [0, 1], [max, -max]), spring);
  const z = useSpring(useTransform(hover, [0, 1], [0, lift]), spring);

  return {
    style: {
      rotateX,
      rotateY,
      z,
      transformPerspective: 1000,
      transformStyle: "preserve-3d" as const,
    },
    handlers: {
      onMouseMove: (e: MouseEvent<HTMLElement>) => {
        const r = e.currentTarget.getBoundingClientRect();
        px.set((e.clientX - r.left) / r.width);
        py.set((e.clientY - r.top) / r.height);
        hover.set(1);
      },
      onMouseLeave: () => {
        px.set(0.5);
        py.set(0.5);
        hover.set(0);
      },
    },
  };
}
