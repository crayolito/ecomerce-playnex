"use client";

import { useEffect, useState } from "react";

const ROTATE_MS = 4000;

/**
 * Barra utilitaria delgada (~32px) encima del header principal.
 * Rota mensajes de valor; con prefers-reduced-motion muestra todos fijos.
 * El caller solo monta este componente si hay mensajes y está habilitada.
 */
export function HeaderUtilityBar({
  messages,
}: {
  messages: readonly string[];
}) {
  const [index, setIndex] = useState(0);
  const [reduceMotion, setReduceMotion] = useState(false);
  const count = messages.length;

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
    if (reduceMotion || count <= 1) return;
    const id = window.setInterval(() => {
      setIndex((current) => (current + 1) % count);
    }, ROTATE_MS);
    return () => window.clearInterval(id);
  }, [reduceMotion, count]);

  if (count === 0) return null;

  const safeIndex = index % count;

  return (
    <div
      className="flex h-8 items-center justify-center bg-surface px-4 text-xs text-muted"
      data-testid="header-utility-bar"
      aria-live="polite"
    >
      {reduceMotion ? (
        <p className="truncate text-center">{messages.join(" · ")}</p>
      ) : (
        <p
          key={safeIndex}
          className="truncate text-center motion-safe:animate-[pns-panel-in_200ms_cubic-bezier(0.23,1,0.32,1)]"
        >
          {messages[safeIndex]}
        </p>
      )}
    </div>
  );
}
