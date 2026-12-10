"use client";

import { useEffect, useState } from "react";
import type { CreateOrderLineInput } from "@/features/cart-view/lib/cart-state";
import type { QuoteResult } from "./contract";

/**
 * Face de datos del quote: el componente no hace `fetch` (design §5).
 * El borde valida el body con el mismo `contract.ts`; acá solo se consume.
 */

export type CheckoutQuoteState = {
  data: QuoteResult | null;
  errorCode: string | null;
  isLoading: boolean;
};

export type CheckoutQuoteInput = {
  lines: CreateOrderLineInput[];
  currency: string;
};

type QuoteResultState = {
  /** Body que produjo este resultado: evita mostrar datos de un carrito anterior. */
  body: string;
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
              data: null,
              errorCode: code ?? "UNKNOWN_ERROR",
            });
          }
          return;
        }
        const payload = (await response.json()) as { data: QuoteResult };
        if (!controller.signal.aborted) {
          setResult({ body, data: payload.data, errorCode: null });
        }
      } catch {
        if (controller.signal.aborted) return;
        // Sin `code` del servidor: la UI usa el fallback del catálogo.
        setResult({ body, data: null, errorCode: "NETWORK_ERROR" });
      }
    })();

    return () => controller.abort();
  }, [body]);

  const matches = result !== null && result.body === body;
  return {
    data: matches ? result.data : null,
    errorCode: matches ? result.errorCode : null,
    isLoading: body !== null && !matches,
  };
}
