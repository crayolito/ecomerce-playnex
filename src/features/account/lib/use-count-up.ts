"use client";

import { useEffect, useState } from "react";

const DURATION_MS = 600;

function easeOutCubic(t: number): number {
  return 1 - (1 - t) ** 3;
}

function prefersReducedMotion(): boolean {
  if (typeof window === "undefined") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * Anima un entero de 0 al valor final (~600ms, ease-out).
 * SSR y primer paint del cliente usan 0 para no romper hidratación.
 * Con reduced-motion salta al valor final en el primer frame.
 */
export function useCountUp(target: number): number {
  const [value, setValue] = useState(0);

  useEffect(() => {
    // Los formatters de dinero (formatBs / formatPrice) exigen entero >= 0.
    // Coercion acá: prefer-reduced-motion y el frame final no pueden filtrar float.
    const safeTarget = Number.isFinite(target)
      ? Math.max(0, Math.round(target))
      : 0;

    if (prefersReducedMotion()) {
      const frame = requestAnimationFrame(() => setValue(safeTarget));
      return () => cancelAnimationFrame(frame);
    }

    let frame = 0;
    const start = performance.now();

    const tick = (now: number) => {
      const elapsed = now - start;
      const t = Math.min(1, elapsed / DURATION_MS);
      setValue(Math.round(safeTarget * easeOutCubic(t)));
      if (t < 1) {
        frame = requestAnimationFrame(tick);
      }
    };

    // Reset + first tick only inside rAF (no sync setState in effect body).
    frame = requestAnimationFrame((now) => {
      setValue(0);
      tick(now);
    });
    return () => cancelAnimationFrame(frame);
  }, [target]);

  return value;
}
