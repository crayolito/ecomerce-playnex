"use client";

import { useEffect, useState } from "react";

const UTILITY_MESSAGES = [
  "Entrega instantánea 24/7",
  "Pago seguro y encriptado",
  "Soporte en minutos",
] as const;

const ROTATE_MS = 4000;

/**
 * Barra utilitaria delgada (~32px) encima del header principal.
 * Rota mensajes de valor; con prefers-reduced-motion muestra los tres fijos.
 */
export function HeaderUtilityBar() {
  const [index, setIndex] = useState(0);
  const [reduceMotion, setReduceMotion] = useState(false);

  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    function sync() {
      setReduceMotion(media.matches);
    }
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);

  useEffect(() => {
    if (reduceMotion) return;
    const id = window.setInterval(() => {
      setIndex((current) => (current + 1) % UTILITY_MESSAGES.length);
    }, ROTATE_MS);
    return () => window.clearInterval(id);
  }, [reduceMotion]);

  return (
    <div
      className="flex h-8 items-center justify-center bg-surface px-4 text-xs text-muted"
      data-testid="header-utility-bar"
      aria-live="polite"
    >
      {reduceMotion ? (
        <p className="truncate text-center">
          {UTILITY_MESSAGES.join(" · ")}
        </p>
      ) : (
        <p
          key={index}
          className="truncate text-center motion-safe:animate-[pns-panel-in_200ms_cubic-bezier(0.23,1,0.32,1)]"
        >
          {UTILITY_MESSAGES[index]}
        </p>
      )}
    </div>
  );
}
