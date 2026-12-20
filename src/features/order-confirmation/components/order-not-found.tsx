import Link from "next/link";
import { ACCOUNT_CTA_CLASS } from "@/features/account/lib/account-ui";

export function OrderNotFound() {
  return (
    <div
      data-testid="order-not-found"
      role="status"
      className="mx-auto flex w-full max-w-lg flex-col gap-4 rounded-2xl border border-surface bg-surface p-6 text-center shadow-elevate-md sm:p-8"
    >
      <h1 className="text-xl font-semibold text-text">Pedido no encontrado</h1>
      <p className="text-sm leading-relaxed text-muted">
        No encontramos un pedido con ese identificador. Revisa el enlace o
        vuelve a Mis compras.
      </p>
      <Link
        href="/cuenta/ordenes"
        className={`${ACCOUNT_CTA_CLASS} mx-auto w-full sm:w-fit`}
      >
        Ver mis compras
      </Link>
    </div>
  );
}
