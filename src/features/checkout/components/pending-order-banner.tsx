"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { readPendingOrder } from "../lib/pending-order-storage";
import { checkPendingOrder } from "../lib/pending-order-verification";

/**
 * Aviso de pedido pendiente (AC-R4-4). Lee el puntero recién al montar y solo
 * lo muestra si el servidor confirma que sigue `pending_payment`.
 */
export function PendingOrderBanner() {
  const [pendingToken, setPendingToken] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const pointer = readPendingOrder();
    if (!pointer) return;
    void checkPendingOrder(pointer, fetch).then((result) => {
      if (cancelled) return;
      setPendingToken(result === "pending" ? pointer.token : null);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  if (pendingToken === null) return null;

  return (
    <div className="mx-auto w-full max-w-6xl px-4 pt-4 sm:px-6">
      <div
        role="status"
        aria-live="polite"
        className="rounded-2xl border border-surface bg-surface px-4 py-3 shadow-elevate-md"
      >
        <Link
          href={`/pedido/${encodeURIComponent(pendingToken)}`}
          className="inline-flex min-h-11 items-center text-sm font-semibold text-action-text transition-[filter] duration-150 ease-out hover:brightness-125 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
        >
          Tienes un pedido pendiente, continuar
        </Link>
      </div>
    </div>
  );
}
