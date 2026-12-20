import type { BadgeTone } from "@/components/ui/badge";
import type { AccountOrderDTO } from "../../../lib/account/dto/types";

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
