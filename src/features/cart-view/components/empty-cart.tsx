import Link from "next/link";
import type { ReactNode } from "react";
import { buttonClassName } from "@/components/ui/button";

type EmptyCartProps = {
  /** 4 productos populares con arte (server-rendered), montados bajo el mensaje. */
  suggestions?: ReactNode;
};

export function EmptyCart({ suggestions = null }: EmptyCartProps) {
  return (
    <div
      data-testid="empty-cart"
      className="mx-auto flex w-full max-w-6xl flex-col items-center gap-10 px-4 py-12 sm:px-6"
    >
      <div className="flex w-full max-w-md flex-col items-center gap-4 rounded-lg border border-white/10 bg-surface px-5 py-8 text-center shadow-elevate-sm sm:gap-5 sm:px-6 sm:py-9">
        <h2 className="text-h2 font-semibold text-text">Tu carrito está vacío</h2>
        <p className="text-base text-muted">
          Explora el catálogo y agrega gift cards o recargas a tu carrito.
        </p>
        <Link href="/catalogo" className={buttonClassName("primary")}>
          Explorar catálogo
        </Link>
      </div>
      {suggestions}
    </div>
  );
}
