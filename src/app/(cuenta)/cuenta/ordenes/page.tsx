import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getPool } from "@/lib/db/pool";
import { loadAccountOrders } from "@/lib/account/queries/account-orders";
import { Badge } from "@/components/ui/badge";
import { Button, buttonClassName } from "@/components/ui/button";
import { Panel } from "@/components/ui/surface";
import { Skeleton } from "@/components/ui/skeleton";
import { formatBobAmount } from "@/features/cuenta/lib/format-bob";
import {
  fulfillmentStatusLabel,
  orderStatusLabel,
} from "@/features/cuenta/lib/status-labels";
import {
  fulfillmentStatusTone,
  orderPrimaryAction,
  orderSecondaryAction,
  orderStatusTone,
} from "@/features/cuenta/lib/order-actions";
import { OrderItemThumb } from "@/features/cuenta/components/order-item-thumb";
import { getCuentaSession } from "@/features/cuenta/lib/current-session";

export const dynamic = "force-dynamic";

type OrdenesPageProps = {
  searchParams: Promise<{ cursor?: string }>;
};

/**
 * `/cuenta/ordenes` (AC-P3/P4): lista paginada propia. El `userId` sale de la
 * sesión; el cursor se valida y un valor inválido cae a la primera página.
 * Cada orden muestra arte real del producto y acciones según su estado (S13).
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
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME;

  return (
    <main
      data-testid="cuenta-ordenes"
      className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-4 py-6 sm:px-6 sm:py-10"
    >
      <header className="space-y-1">
        <h1 className="text-h2 font-bold tracking-tight text-text">Mis órdenes</h1>
        <p className="text-sm text-muted">
          Compras hechas con tu cuenta. Las de invitado se vinculan al verificar
          tu correo.
        </p>
      </header>

      {result.orders.length === 0 ? (
        <Panel className="flex flex-col items-start gap-3">
          <div>
            <p className="text-h3 font-semibold text-text">Todavía no hay órdenes</p>
            <p className="mt-1 text-sm text-muted">
              Cuando compres algo, lo vas a ver aquí.
            </p>
          </div>
          <Button href="/catalogo" variant="primary" size="md">
            Explorar catálogo
          </Button>
        </Panel>
      ) : (
        <ul className="flex flex-col gap-4">
          {result.orders.map((order) => {
            const primary = orderPrimaryAction(order);
            const secondary = orderSecondaryAction(order);
            return (
              <li key={order.id} data-testid="cuenta-orden">
                <Panel as="article" className="flex flex-col gap-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-semibold tabular-nums text-text">
                          {order.publicCode}
                        </p>
                        <Badge tone={orderStatusTone(order.status)}>
                          {orderStatusLabel(order.status)}
                        </Badge>
                      </div>
                      <p className="text-xs text-muted">
                        {new Date(order.createdAt).toLocaleDateString("es-BO")}
                      </p>
                    </div>
                    <p className="text-h3 font-bold tabular-nums text-text">
                      {formatBobAmount(order.total)}
                    </p>
                  </div>

                  <ul className="flex flex-col gap-3">
                    {order.items.map((item) => (
                      <li key={item.id} className="flex gap-3">
                        <OrderItemThumb item={item} cloudName={cloudName} />
                        <div className="flex min-w-0 flex-1 flex-col gap-1">
                          <p className="text-sm font-medium text-text">
                            {item.productTitle}
                          </p>
                          <p className="text-sm text-muted">
                            {item.variantName} × {item.quantity}
                          </p>
                          <div className="mt-1">
                            <Badge tone={fulfillmentStatusTone(item.fulfillmentStatus)}>
                              {fulfillmentStatusLabel(item.fulfillmentStatus)}
                            </Badge>
                          </div>
                        </div>
                      </li>
                    ))}
                  </ul>

                  <div className="flex flex-wrap gap-2 border-t border-white/10 pt-4">
                    <Button
                      href={primary.href}
                      variant={primary.variant}
                      size="md"
                    >
                      {primary.label}
                    </Button>
                    {secondary ? (
                      <Link
                        href={secondary.href}
                        className={buttonClassName("ghost", "md")}
                      >
                        {secondary.label}
                      </Link>
                    ) : null}
                  </div>
                </Panel>
              </li>
            );
          })}
        </ul>
      )}

      {result.nextCursor ? (
        <Link
          href={`/cuenta/ordenes?cursor=${encodeURIComponent(result.nextCursor)}`}
          className={buttonClassName("outline", "md", "self-center")}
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
      <Skeleton className="h-8 w-48" />
      <Skeleton className="h-40 w-full rounded-lg" />
      <Skeleton className="h-40 w-full rounded-lg" />
    </div>
  );
}
