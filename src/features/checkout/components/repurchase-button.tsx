"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { emptyCart } from "@/features/cart-view/lib/cart-state";
import { useCart } from "@/features/cart-view/lib/use-cart";
import { checkoutErrorCopy } from "../lib/checkout-error-copy";
import { parseRepurchaseResponse } from "../lib/repurchase-contract";
import {
  addRepurchaseLines,
  repurchaseNavigationTarget,
} from "../lib/repurchase-cart";

/**
 * "Volver a comprar" para pedidos expirados (AC-R3-3): trae las líneas del
 * pedido y las repuebla en el carrito con `addLine`; el precio/stock se recotiza
 * en servidor al crear el pedido nuevo.
 */
export function RepurchaseButton({ token }: { token: string }) {
  const router = useRouter();
  const { state: cart, addLine } = useCart();
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  async function repurchase() {
    setLoading(true);
    setNotice(null);
    try {
      const response = await fetch(
        `/api/orders/${encodeURIComponent(token)}/repurchase`,
        { cache: "no-store", headers: { accept: "application/json" } },
      );
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as
          | { code?: unknown }
          | null;
        const code = typeof body?.code === "string" ? body.code : "UNKNOWN_ERROR";
        const copy = checkoutErrorCopy(code);
        setNotice(`${copy.title}. ${copy.action ?? "Prueba de nuevo en unos segundos."}`);
        return;
      }
      const parsed = parseRepurchaseResponse(await response.json().catch(() => null));
      if (!parsed) {
        setNotice("No pudimos cargar los productos del pedido. Prueba de nuevo.");
        return;
      }
      const { addedCount } = addRepurchaseLines(cart ?? emptyCart(), parsed.lines);
      if (addedCount > 0) {
        for (const line of parsed.lines) {
          addLine({
            variantId: line.variantId,
            quantity: line.quantity,
            inputData: { ...line.inputData },
            display: { ...line.display },
          });
        }
        if (repurchaseNavigationTarget(addedCount)) router.push("/carrito");
        return;
      }
      if (parsed.lines.length === 0 || parsed.skippedCount > 0) {
        setNotice(
          "Los productos de este pedido ya no están disponibles. Revisa el catálogo.",
        );
        return;
      }
      setNotice("No se pudieron agregar los productos. Prueba de nuevo.");
    } catch {
      setNotice("No pudimos volver a comprar. Revisa tu conexión y prueba de nuevo.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        onClick={() => void repurchase()}
        disabled={loading}
        className="inline-flex min-h-11 w-fit items-center justify-center rounded-xl bg-action px-4 text-sm font-semibold text-text transition-[filter] duration-150 ease-out hover:brightness-110 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action disabled:opacity-60"
      >
        {loading ? "Agregando…" : "Volver a comprar"}
      </button>
      {notice ? (
        <p role="alert" className="text-sm text-danger">
          {notice}
        </p>
      ) : null}
    </div>
  );
}
