import type { BadgeTone } from "@/components/ui/badge";
import type {
  AccountOrderDTO,
  AccountOrderItemDTO,
} from "../../../lib/account/dto/types";
import { fulfillmentStatusLabel, orderStatusLabel } from "./status-labels";

/**
 * Criterio de presentación para `/cuenta/ordenes` (dirección de arte §2/§8):
 * el estado de la orden decide el tono real del Badge y las acciones útiles
 * que se ofrecen al cliente sin inventar flujos que no existen.
 */
export function orderStatusTone(status: string): BadgeTone {
  switch (status) {
    case "paid":
    case "completed":
      return "success";
    case "pending_payment":
      return "warning";
    case "expired":
    case "cancelled":
      return "neutral";
    default:
      return "neutral";
  }
}

export function fulfillmentStatusTone(status: string): BadgeTone {
  switch (status) {
    case "delivered":
      return "success";
    case "failed":
    case "cancelled":
      return "danger";
    case "processing":
    case "awaiting_manual":
    case "reserved":
      return "warning";
    default:
      return "neutral";
  }
}

type ItemForState = Pick<AccountOrderItemDTO, "fulfillmentStatus" | "refundStatus">;

/** Reembolso completado: el ítem se muestra «Reembolsado» y cuenta como resuelto. */
export function isItemRefunded(item: ItemForState): boolean {
  return item.refundStatus === "done";
}

/** Falla de proveedor aún no reembolsada: visible como «En revisión». */
export function isItemUnderReview(item: ItemForState): boolean {
  return item.fulfillmentStatus === "failed" && !isItemRefunded(item);
}

/** Ítem resuelto para el cierre del pedido: entregado, reembolsado o cancelado. */
export function isItemResolved(item: ItemForState): boolean {
  return (
    item.fulfillmentStatus === "delivered" ||
    item.fulfillmentStatus === "cancelled" ||
    isItemRefunded(item)
  );
}

export type BuyerItemState = {
  label: string;
  tone: BadgeTone;
  note: string | null;
};

/**
 * Estado propio del ítem para el comprador. Nunca expone `failure_reason` ni
 * tecnicismos: una falla de proveedor es «En revisión» y un reembolso `done`
 * es «Reembolsado».
 */
export function buyerItemState(item: ItemForState): BuyerItemState {
  if (isItemRefunded(item)) {
    return {
      label: "Reembolsado",
      tone: "action",
      note: "El importe de este ítem fue reembolsado.",
    };
  }
  if (item.fulfillmentStatus === "failed") {
    return {
      label: "En revisión",
      tone: "warning",
      note: "Estamos revisando tu producto; te avisamos cuando se resuelva.",
    };
  }
  switch (item.fulfillmentStatus) {
    case "delivered":
      return { label: "Entregado", tone: "success", note: null };
    case "awaiting_manual":
      return {
        label: "Pendiente de entrega manual",
        tone: "warning",
        note: "Abre el chat de entrega del pedido para coordinar tu producto.",
      };
    case "processing":
      return { label: "En proceso", tone: "warning", note: null };
    case "reserved":
      return { label: "Reservado", tone: "warning", note: null };
    case "cancelled":
      return { label: "Cancelado", tone: "neutral", note: null };
    default:
      return {
        label: fulfillmentStatusLabel(item.fulfillmentStatus),
        tone: "neutral",
        note: null,
      };
  }
}

export type OrderProgress = {
  total: number;
  delivered: number;
  refunded: number;
  underReview: number;
  resolved: number;
  awaitingManual: boolean;
  /** Resumen legible: «3 de 5 ítems entregados» o «… resueltos» con reembolsos. */
  label: string;
};

export function orderProgress(order: AccountOrderDTO): OrderProgress {
  const total = order.items.length;
  const delivered = order.items.filter((item) => item.fulfillmentStatus === "delivered").length;
  const refunded = order.items.filter(isItemRefunded).length;
  const underReview = order.items.filter(isItemUnderReview).length;
  const resolved = order.items.filter(isItemResolved).length;
  const awaitingManual = order.items.some(
    (item) => item.fulfillmentStatus === "awaiting_manual",
  );
  const noun = refunded > 0 ? "resueltos" : "entregados";
  return {
    total,
    delivered,
    refunded,
    underReview,
    resolved,
    awaitingManual,
    label: `${resolved} de ${total} ítems ${noun}`,
  };
}

export type CustomerOrderStatus = {
  label: string;
  tone: BadgeTone;
  /** Aclaración amigable cuando hay ítems en revisión o reembolsados. */
  clarification: string | null;
};

/**
 * Estado general mostrado al comprador. Respeta `orders.status`, pero un
 * pedido `fulfilling` con ítems en revisión se comunica como «En revisión», y
 * «Completado» solo se muestra si todos los ítems están resueltos.
 */
export function customerOrderStatus(order: AccountOrderDTO): CustomerOrderStatus {
  const progress = orderProgress(order);
  const clarifications: string[] = [];
  if (progress.underReview > 0) clarifications.push("Hay ítems en revisión.");
  if (progress.refunded > 0) clarifications.push("Incluye ítems reembolsados.");
  const clarification = clarifications.length > 0 ? clarifications.join(" ") : null;

  if (order.status === "fulfilling" && progress.underReview > 0) {
    return { label: "En revisión", tone: "warning", clarification };
  }
  if (
    order.status === "completed" &&
    order.items.some((item) => !isItemResolved(item))
  ) {
    return { label: "En proceso", tone: "warning", clarification };
  }
  return {
    label: orderStatusLabel(order.status),
    tone: orderStatusTone(order.status),
    clarification,
  };
}

export type OrderSecondaryAction =
  | { kind: "repurchase"; label: string; href: string }
  | { kind: "catalog"; label: string; href: string };

/**
 * Acciones por estado (S13): una acción principal y a lo sumo una secundaria,
 * todas apuntando a rutas reales del sitio.
 */
export function orderPrimaryAction(order: AccountOrderDTO): {
  href: string;
  label: string;
  variant: "primary" | "outline";
} {
  if (order.status === "pending_payment") {
    return {
      href: "/pedido/recuperar",
      label: "Recuperar pedido",
      variant: "primary",
    };
  }
  if (order.status === "expired" || order.status === "cancelled") {
    return { href: "/catalogo", label: "Ver catálogo", variant: "outline" };
  }
  const hasDigital = order.items.some((item) => item.hasDigitalContent);
  if (hasDigital) {
    return { href: "/cuenta/ordenes?vista=entregas", label: "Ver contenido", variant: "primary" };
  }
  return { href: "/cuenta/soporte-garantias", label: "Soporte", variant: "outline" };
}

export function orderSecondaryAction(order: AccountOrderDTO): OrderSecondaryAction | null {
  if (order.status === "pending_payment") {
    return { kind: "catalog", label: "Ver catálogo", href: "/catalogo" };
  }
  if (order.status === "expired" || order.status === "cancelled") {
    return null;
  }
  const first = order.items[0];
  if (first?.productSlug) {
    return { kind: "repurchase", label: "Volver a comprar", href: `/productos/${first.productSlug}` };
  }
  return null;
}
