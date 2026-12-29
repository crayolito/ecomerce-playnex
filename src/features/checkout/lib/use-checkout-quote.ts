"use client";

import { useEffect, useState } from "react";
import type { CreateOrderLineInput } from "@/features/cart-view/lib/cart-state";
import { GEO_COUNTRY_CHANGED_EVENT } from "../../../lib/currency/geo-cookie";
import type { QuoteResult } from "./contract";

/**
 * Face de datos del quote: el componente no hace `fetch` (design §5).
 * El borde valida el body con el mismo `contract.ts`; acá solo se consume.
 *
 * AC-MR-18: un quote de más de 5 minutos no sirve para pagar. El hook lo marca
 * vencido y dispara una re-cotización; el server SIEMPRE re-resuelve en create.
 */

/** TTL del quote: pasado este tiempo los precios pueden estar viejos. */
export const QUOTE_TTL_MS = 5 * 60 * 1000;

/** Puro (testeable con reloj inyectado): el quote venció a los 5 minutos. */
export function isQuoteExpired(fetchedAt: number, now: number = Date.now()): boolean {
  return now - fetchedAt >= QUOTE_TTL_MS;
}

export type CheckoutQuoteState = {
  data: QuoteResult | null;
  errorCode: string | null;
  isLoading: boolean;
  /** El quote superó su TTL: la UI bloquea el pago hasta recibir uno nuevo. */
  isStale: boolean;
};

export type CheckoutQuoteInput = {
  lines: CreateOrderLineInput[];
  currency: string;
};

type QuoteResultState = {
  /** Body que produjo este resultado: evita mostrar datos de un carrito anterior. */
  body: string;
  /** Ronda de fetch: una re-cotización no coincide hasta que llega su respuesta. */
  revision: number;
  fetchedAt: number;
  data: QuoteResult | null;
  errorCode: string | null;
};

async function readProblemCode(response: Response): Promise<string | null> {
  try {
    const body = (await response.json()) as { code?: unknown };
    return typeof body.code === "string" ? body.code : null;
  } catch {
    return null;
  }
}

export function useCheckoutQuote(
  input: CheckoutQuoteInput | null,
): CheckoutQuoteState {
  const body = input
    ? JSON.stringify({ lines: input.lines, currency: input.currency })
    : null;
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<QuoteResultState | null>(null);

  useEffect(() => {
    if (body === null) return;
    const controller = new AbortController();

    void (async () => {
      try {
        const response = await fetch("/api/orders/quote", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body,
          cache: "no-store",
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        if (!response.ok) {
          const code = await readProblemCode(response);
          if (!controller.signal.aborted) {
            setResult({
              body,
              revision,
              fetchedAt: Date.now(),
              data: null,
              errorCode: code ?? "UNKNOWN_ERROR",
            });
          }
          return;
        }
        const payload = (await response.json()) as { data: QuoteResult };
        if (!controller.signal.aborted) {
          setResult({
            body,
            revision,
            fetchedAt: Date.now(),
            data: payload.data,
            errorCode: null,
          });
        }
      } catch {
        if (controller.signal.aborted) return;
        // Sin `code` del servidor: la UI usa el fallback del catálogo.
        setResult({
          body,
          revision,
          fetchedAt: Date.now(),
          data: null,
          errorCode: "NETWORK_ERROR",
        });
      }
    })();

    return () => controller.abort();
  }, [body, revision]);

  useEffect(() => {
    const requote = () => setRevision((current) => current + 1);
    window.addEventListener(GEO_COUNTRY_CHANGED_EVENT, requote);
    return () => window.removeEventListener(GEO_COUNTRY_CHANGED_EVENT, requote);
  }, []);

  const matches =
    result !== null && result.body === body && result.revision === revision;

  // Clave del quote vigente. El vencimiento se marca con un timer (callback),
  // nunca con setState síncrono en el cuerpo del efecto.
  const currentKey =
    result === null ? null : `${result.body}:${result.revision}`;
  const [expiredKey, setExpiredKey] = useState<string | null>(null);

  useEffect(() => {
    if (!matches || result === null) return;
    const remaining = result.fetchedAt + QUOTE_TTL_MS - Date.now();
    const timer = setTimeout(() => {
      setExpiredKey(`${result.body}:${result.revision}`);
      // Vencido ⇒ re-cotizar. Mientras llega la respuesta no hay quote vigente.
      setRevision((current) => current + 1);
    }, Math.max(0, remaining));
    return () => clearTimeout(timer);
  }, [matches, result]);

  const isStale = currentKey !== null && expiredKey === currentKey;

  return {
    data: matches ? result.data : null,
    errorCode: matches ? result.errorCode : null,
    isLoading: body !== null && !matches,
    isStale,
  };
}
