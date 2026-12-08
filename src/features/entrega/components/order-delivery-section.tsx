import type { OrderDeliveryViewDTO } from "../application/get-order-delivery-view";
import { CredentialFields } from "../../order-confirmation/components/credential-fields";
import { ManualDeliveryPending } from "../../order-confirmation/components/manual-delivery-pending";

const STATUS_LABEL: Record<string, string> = {
  pending: "Pendiente",
  reserved: "Reservado",
  processing: "Procesando",
  awaiting_manual: "Entrega manual",
  delivered: "Entregado",
  failed: "No disponible",
  cancelled: "Cancelado",
};

/**
 * Vista cliente de la entrega (AC-E13/AC-E14): reusa los componentes de la
 * confirmación sin cambiar el lenguaje visual. `failed` es genérico: nunca
 * muestra `failure_reason`.
 */
export function OrderDeliverySection({ view }: { view: OrderDeliveryViewDTO }) {
  return (
    <section
      data-testid="order-delivery-section"
      className="flex flex-col gap-4"
      aria-labelledby="order-delivery-heading"
    >
      <h2
        id="order-delivery-heading"
        className="text-lg font-semibold text-text sm:text-xl"
      >
        Tu entrega
      </h2>

      <ul className="flex flex-col gap-3">
        {view.items.map((item, index) => (
          <li
            key={`${item.productTitle}-${index}`}
            data-testid="order-delivery-item"
            data-status={item.fulfillmentStatus}
            className="rounded-2xl border border-surface bg-surface p-4 shadow-elevate-sm sm:p-5"
          >
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="text-sm font-semibold text-text">
                {item.productTitle}
                {item.variantName ? (
                  <span className="ml-1 font-normal text-muted">
                    · {item.variantName}
                  </span>
                ) : null}
              </p>
              <span className="text-xs text-muted">
                Cantidad: <span className="tabular-nums">{item.quantity}</span>
              </span>
            </div>

            <p className="mt-1 text-xs font-medium uppercase tracking-wide text-muted">
              {STATUS_LABEL[item.fulfillmentStatus] ?? item.fulfillmentStatus}
            </p>

            {item.fulfillmentStatus === "delivered" && item.content ? (
              <div className="mt-3">
                <CredentialFields
                  fields={item.content}
                  showTitle
                  testId={`order-delivery-content-${index}`}
                />
              </div>
            ) : null}

            {item.fulfillmentStatus === "awaiting_manual" ? (
              <div className="mt-3">
                <ManualDeliveryPending />
              </div>
            ) : null}

            {item.fulfillmentStatus === "failed" ? (
              <p className="mt-2 text-sm leading-relaxed text-muted">
                No pudimos completar esta entrega. El equipo de soporte ya fue
                notificado y te contactará para resolverlo.
              </p>
            ) : null}
          </li>
        ))}
      </ul>

      {view.support.email || view.support.whatsapp ? (
        <div className="rounded-xl border border-surface bg-bg px-4 py-3 text-sm text-muted">
          <p className="font-medium text-text">¿Necesitás ayuda con tu pedido?</p>
          <p className="mt-1">
            {view.support.email ? (
              <a className="underline" href={`mailto:${view.support.email}`}>
                {view.support.email}
              </a>
            ) : null}
            {view.support.email && view.support.whatsapp ? " · " : null}
            {view.support.whatsapp ? (
              <a
                className="underline"
                href={`https://wa.me/${view.support.whatsapp.replace(/\D/g, "")}`}
                rel="noopener noreferrer"
                target="_blank"
              >
                WhatsApp
              </a>
            ) : null}
          </p>
        </div>
      ) : null}
    </section>
  );
}
