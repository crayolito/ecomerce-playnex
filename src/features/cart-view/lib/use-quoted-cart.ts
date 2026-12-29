"use client";

import { useState } from "react";
import type { QuoteLineResult } from "../../checkout/lib/contract";
import { useCheckoutQuote } from "../../checkout/lib/use-checkout-quote";
import { cartQuoteLines, mergeQuotedPrices, withQuotedPrices } from "./cart-quoted-prices";
import type { CartState } from "./cart-state";

export function useQuotedCart(stored: CartState | null, currency: string) {
  const quote = useCheckoutQuote(
    stored && stored.lines.length > 0 ? { lines: cartQuoteLines(stored), currency } : null,
  );
  const [known, setKnown] = useState<{ currency: string; source: readonly QuoteLineResult[]; lines: QuoteLineResult[] } | null>(null);
  const current = known?.currency === currency ? known : null;
  if (quote.data && current?.source !== quote.data.lines) {
    const source = quote.data.lines;
    setKnown({ currency, source, lines: mergeQuotedPrices(current?.lines ?? [], source) });
  }
  const lines = quote.data?.lines ?? current?.lines ?? null;
  return {
    state: stored && lines ? withQuotedPrices(stored, lines) : stored,
    isLoading: quote.isLoading && lines === null,
    errorCode: quote.errorCode,
  };
}
