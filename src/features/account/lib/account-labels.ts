import type {
  AccountGiftcardEstado,
  AccountOrderEstado,
  AccountOrderTipo,
  AccountSupportTicketEstado,
  AccountSupportTicketTipo,
} from "../../../../data/account.types";

export function orderTipoLabel(tipo: AccountOrderTipo): string {
  switch (tipo) {
    case "suscripcion_digital":
      return "Suscripción digital";
    case "recarga":
      return "Recarga";
    case "giftcard":
      return "Giftcard";
  }
}

export function orderEstadoLabel(estado: AccountOrderEstado): string {
  switch (estado) {
    case "activa":
      return "Activa";
    case "completada":
      return "Completada";
    case "cancelada":
      return "Cancelada";
  }
}

export function giftcardEstadoLabel(estado: AccountGiftcardEstado): string {
  return estado === "activa" ? "Activa" : "Usada";
}

export function supportTicketTipoLabel(
  tipo: AccountSupportTicketTipo,
): string {
  switch (tipo) {
    case "cuenta_caida":
      return "Cuenta caída";
    case "credenciales_incorrectas":
      return "Credenciales incorrectas";
    case "acceso_fallido":
      return "Acceso fallido";
    case "otro":
      return "Otro";
  }
}

export function supportTicketEstadoLabel(
  estado: AccountSupportTicketEstado,
): string {
  switch (estado) {
    case "abierto":
      return "Abierto";
    case "en_revision":
      return "En revisión";
    case "resuelto":
      return "Resuelto";
  }
}
