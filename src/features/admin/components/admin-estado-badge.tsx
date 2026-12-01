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
