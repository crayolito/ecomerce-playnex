import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getPool } from "@/lib/db/pool";
import { loadAccountGiftcards } from "@/lib/account/queries/account-giftcards";
import { loadAccountOrders } from "@/lib/account/queries/account-orders";
import { Badge } from "@/components/ui/badge";
import { Button, buttonClassName } from "@/components/ui/button";
import { Panel } from "@/components/ui/surface";
import { Skeleton } from "@/components/ui/skeleton";
import { formatOrderTotal } from "@/features/cuenta/lib/format-order-total";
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
import { GiftcardsList } from "@/features/cuenta/components/giftcards-list";
import { OrderChatButton } from "@/features/cuenta/components/order-chat-button";
import { OrderItemThumb } from "@/features/cuenta/components/order-item-thumb";
import { getCuentaSession } from "@/features/cuenta/lib/current-session";

export const dynamic = "force-dynamic";

type OrdenesPageProps = {
  searchParams: Promise<{ cursor?: string; estado?: string; vista?: string }>;
};

const ORDER_FILTERS = [
  { id: "todas", label: "Todas", statuses: null },
  { id: "pendientes", label: "Pendientes", statuses: ["pending_payment"] },
  { id: "pagadas", label: "Pagadas", statuses: ["paid", "fulfilling"] },
  { id: "completadas", label: "Completadas", statuses: ["completed"] },
  { id: "otras", label: "Vencidas o canceladas", statuses: ["expired", "cancelled"] },
] as const;

function resolveFilter(raw: string | undefined): (typeof ORDER_FILTERS)[number] {
  return ORDER_FILTERS.find((filter) => filter.id === raw) ?? ORDER_FILTERS[0];
}

function filterHref(id: string): string {
  return id === "todas" ? "/cuenta/ordenes" : `/cuenta/ordenes?estado=${encodeURIComponent(id)}`;
}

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

  const activeFilter = resolveFilter(params.estado);
  const [result, giftcardsResult] = await Promise.all([
    loadAccountOrders(
      getPool(),
      session.userId,
      params.cursor,
      activeFilter.statuses ? [...activeFilter.statuses] : null,
    ),
    loadAccountGiftcards(getPool(), session.userId),
  ]);
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
  const showDeliveries = params.vista === "entregas" || giftcardsResult.giftcards.length > 0;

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

      <nav aria-label="Filtrar órdenes por estado" className="flex flex-wrap gap-2">
        {ORDER_FILTERS.map((filter) => {
          const active = filter.id === activeFilter.id;
          return (
            <Link
              key={filter.id}
              href={filterHref(filter.id)}
              aria-current={active ? "page" : undefined}
              className={
                active
                  ? "inline-flex min-h-11 items-center rounded-md bg-brand px-3 text-sm font-semibold text-text"
                  : "inline-flex min-h-11 items-center rounded-md border border-white/10 px-3 text-sm font-medium text-muted transition-colors duration-150 ease-out hover:bg-surface hover:text-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
              }
            >
              {filter.label}
            </Link>
          );
        })}
      </nav>

      {showDeliveries ? (
        <section id="entregas" aria-labelledby="cuenta-entregas-title" className="space-y-3">
          <div className="space-y-1">
            <h2 id="cuenta-entregas-title" className="text-h3 font-semibold text-text">
              Entregas digitales
            </h2>
            <p className="text-sm text-muted">
              Códigos y cuentas de tus compras. El contenido se muestra solo cuando lo pedís.
            </p>
          </div>
          {giftcardsResult.giftcards.length === 0 ? (
            <Panel>
              <p className="text-sm text-muted">Todavía no hay entregas digitales para mostrar.</p>
            </Panel>
          ) : (
            <GiftcardsList giftcards={giftcardsResult.giftcards} />
          )}
        </section>
      ) : null}

      {result.orders.length === 0 ? (
        <Panel className="flex flex-col items-start gap-3">
          <div>
            <p className="text-h3 font-semibold text-text">
              {activeFilter.id === "todas" ? "Todavía no hay órdenes" : "No hay órdenes en este filtro"}
            </p>
            <p className="mt-1 text-sm text-muted">
              {activeFilter.id === "todas"
                ? "Cuando compres algo, lo vas a ver aquí."
                : "Probá con otro estado o mirá todas tus órdenes."}
            </p>
          </div>
          <Button
            href={activeFilter.id === "todas" ? "/catalogo" : "/cuenta/ordenes"}
            variant="primary"
            size="md"
          >
            {activeFilter.id === "todas" ? "Explorar catálogo" : "Ver todas las órdenes"}
          </Button>
        </Panel>
      ) : (
        <ul className="flex flex-col gap-4">
          {result.orders.map((order) => {
            const primary = orderPrimaryAction(order);
            const secondary = orderSecondaryAction(order);
            const hasAwaitingManual = order.items.some(
              (item) => item.fulfillmentStatus === "awaiting_manual",
            );
            const canOpenOrderChat =
              (order.status === "paid" ||
                order.status === "fulfilling" ||
                order.status === "completed") &&
              !hasAwaitingManual;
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
                      {formatOrderTotal(order.total, order.currency)}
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
                          {item.fulfillmentStatus === "awaiting_manual" ? (
                            <div className="mt-2">
                              <OrderChatButton
                                target={{ topic: "manual_request", orderItemId: item.id }}
                                label="Abrir chat de entrega"
                                testId={`cuenta-chat-manual-${item.id}`}
                              />
                            </div>
                          ) : null}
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
                    {canOpenOrderChat ? (
                      <OrderChatButton
                        target={{ topic: "order_issue", orderId: order.id }}
                        label="Abrir chat de soporte"
                        testId={`cuenta-chat-pedido-${order.id}`}
                      />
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
          href={`${activeFilter.id === "todas" ? "/cuenta/ordenes" : `/cuenta/ordenes?estado=${encodeURIComponent(activeFilter.id)}`}${activeFilter.id === "todas" ? "?" : "&"}cursor=${encodeURIComponent(result.nextCursor)}`}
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
