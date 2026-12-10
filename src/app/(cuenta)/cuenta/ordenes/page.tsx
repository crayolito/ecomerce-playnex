import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getPool } from "@/lib/db/pool";
import { loadAccountOrders } from "@/lib/account/queries/account-orders";
import { formatBobAmount } from "@/features/cuenta/lib/format-bob";
import { fulfillmentStatusLabel, orderStatusLabel } from "@/features/cuenta/lib/status-labels";
import { getCuentaSession } from "@/features/cuenta/lib/current-session";

export const dynamic = "force-dynamic";

type OrdenesPageProps = {
  searchParams: Promise<{ cursor?: string }>;
};

/**
 * `/cuenta/ordenes` (AC-P3/P4): lista paginada propia. El `userId` sale de la
 * sesión; el cursor se valida y un valor inválido cae a la primera página.
 */
export default function CuentaOrdenesPage({ searchParams }: OrdenesPageProps) {
  return (
    <Suspense fallback={<OrdersFallback />}>
      <OrdenesBody searchParams={searchParams} />
    </Suspense>
  );
}

async function OrdenesBody({ searchParams }: OrdenesPageProps) {
  const params = await searchParams;
  const session = await getCuentaSession();
  if (!session) redirect("/login?next=/cuenta/ordenes");

  const result = await loadAccountOrders(getPool(), session.userId, params.cursor);

  return (
    <main
      data-testid="cuenta-ordenes"
      className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-4 py-6 sm:px-6 sm:py-10"
    >
      <header className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight text-text sm:text-3xl">
          Mis órdenes
        </h1>
        <p className="text-sm text-muted">
          Compras hechas con tu cuenta. Las de invitado se vinculan al verificar
          tu correo.
        </p>
      </header>

      {result.orders.length === 0 ? (
        <div className="rounded-xl bg-surface p-6 text-center">
          <p className="text-sm font-semibold text-text">Todavía no hay órdenes</p>
          <p className="mt-1 text-sm text-muted">
            Cuando compres algo, lo vas a ver acá.
          </p>
          <Link
            href="/catalogo"
            className="mt-4 inline-flex min-h-11 items-center rounded-lg bg-action px-4 text-sm font-semibold text-text hover:brightness-125 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
          >
            Explorar catálogo
          </Link>
        </div>
      ) : (
        <ul className="flex flex-col gap-3">
          {result.orders.map((order) => (
            <li
              key={order.id}
              data-testid="cuenta-orden"
              className="rounded-xl bg-surface p-4 shadow-elevate-sm"
            >
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="text-sm font-semibold text-text">{order.publicCode}</p>
                <span className="rounded-full bg-bg px-3 py-1 text-xs font-medium text-muted">
                  {orderStatusLabel(order.status)}
                </span>
              </div>
              <p className="mt-1 text-xs text-muted">
                {new Date(order.createdAt).toLocaleDateString("es-BO")} ·{" "}
                {formatBobAmount(order.total)}
              </p>
              <ul className="mt-3 space-y-1">
                {order.items.map((item) => (
                  <li key={item.id} className="flex flex-wrap justify-between gap-2 text-sm">
                    <span className="text-text">
                      {item.productTitle} · {item.variantName} ×{item.quantity}
                    </span>
                    <span className="text-xs text-muted">
                      {fulfillmentStatusLabel(item.fulfillmentStatus)}
                    </span>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}

      {result.nextCursor ? (
        <Link
          href={`/cuenta/ordenes?cursor=${encodeURIComponent(result.nextCursor)}`}
          className="inline-flex min-h-11 items-center justify-center rounded-lg border border-surface px-4 text-sm font-medium text-text hover:brightness-125 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
        >
          Ver más
        </Link>
      ) : null}
    </main>
  );
}

function OrdersFallback() {
  return (
    <div className="mx-auto w-full max-w-4xl space-y-4 px-4 py-6 sm:px-6 sm:py-10">
      <div className="h-8 w-48 rounded-md bg-surface" aria-hidden="true" />
      <div className="h-24 w-full rounded-xl bg-surface" aria-hidden="true" />
      <div className="h-24 w-full rounded-xl bg-surface" aria-hidden="true" />
    </div>
  );
}
