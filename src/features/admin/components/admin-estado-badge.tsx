import { StatusBadge } from "@/features/account/components/status-badge";
import {
  BadgeCheckIcon,
  BadgeClockIcon,
  BadgeShieldIcon,
  BadgeXIcon,
} from "@/features/account/components/status-badge-icons";
import {
  customerRoleLabel,
  orderEstadoLabel,
  productEstadoLabel,
} from "../../../../data/admin";
import type {
  AdminCustomerRow,
  AdminOrderEstado,
  AdminProductEstado,
} from "../../../../data/admin.types";
import type { OrderStatus } from "../application/list-orders";

/** Estados reales de `orders.status` (CHECK del schema) — el mock usaba otros. */
const ORDER_STATUS_LABEL: Record<OrderStatus, string> = {
  pending_payment: "Pendiente de pago",
  paid: "Pagado",
  fulfilling: "En preparación",
  completed: "Completado",
  expired: "Expirado",
  cancelled: "Cancelado",
};

export function OrderStatusBadge({ status }: { status: OrderStatus }) {
  const tone =
    status === "completed"
      ? "success"
      : status === "paid" || status === "fulfilling"
        ? "action"
        : status === "pending_payment"
          ? "warning"
          : status === "expired"
            ? "muted"
            : "danger";
  const icon =
    status === "pending_payment" || status === "expired" ? (
      <BadgeClockIcon />
    ) : status === "cancelled" ? (
      <BadgeXIcon />
    ) : (
      <BadgeCheckIcon />
    );
  return <StatusBadge label={ORDER_STATUS_LABEL[status]} tone={tone} icon={icon} />;
}

export function ProductEstadoBadge({
  estado,
}: {
  estado: AdminProductEstado;
}) {
  const tone =
    estado === "activo"
      ? "success"
      : estado === "borrador"
        ? "muted"
        : "danger";
  const icon =
    estado === "activo" ? (
      <BadgeCheckIcon />
    ) : estado === "borrador" ? (
      <BadgeShieldIcon />
    ) : (
      <BadgeXIcon />
    );
  return (
    <StatusBadge label={productEstadoLabel(estado)} tone={tone} icon={icon} />
  );
}

export function OrderEstadoBadge({ estado }: { estado: AdminOrderEstado }) {
  const tone =
    estado === "entregado"
      ? "success"
      : estado === "pagado"
        ? "action"
        : estado === "pendiente"
          ? "warning"
          : "danger";
  const icon =
    estado === "pendiente" ? (
      <BadgeClockIcon />
    ) : estado === "cancelado" ? (
      <BadgeXIcon />
    ) : (
      <BadgeCheckIcon />
    );
  return (
    <StatusBadge label={orderEstadoLabel(estado)} tone={tone} icon={icon} />
  );
}

export function CustomerRoleBadge({
  rol,
}: {
  rol: AdminCustomerRow["rol"];
}) {
  return (
    <StatusBadge
      label={customerRoleLabel(rol)}
      tone={rol === "revendedor" ? "action" : "muted"}
      icon={<BadgeShieldIcon />}
    />
  );
}
