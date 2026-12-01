import {
  ADMIN_MANUAL_WAIT_HOURS_THRESHOLD,
} from "../../../../data/admin";
import type {
  AdminManualDeliveryRow,
} from "../../../../data/admin.types";
import type { CredentialField } from "../../../../data/order-confirmation.types";

export type ManualCredentialDraft = {
  usuario: string;
  correo: string;
  contrasena: string;
  perfil: string;
  fechaCorte: string;
};

export const EMPTY_CREDENTIAL_DRAFT: ManualCredentialDraft = {
  usuario: "",
  correo: "",
  contrasena: "",
  perfil: "",
  fechaCorte: "",
};

/** Solo manual + pendiente. */
export function filterPendingManualDeliveries(
  rows: AdminManualDeliveryRow[],
): AdminManualDeliveryRow[] {
  return rows.filter(
    (row) => row.deliveryType === "manual" && row.estado === "pendiente",
  );
}

/**
 * Horas enteras de espera entre purchasedAt y asOfDateTime (UTC).
 * No usa Date.now().
 */
export function hoursWaiting(
  purchasedAtIso: string,
  asOfDateTimeIso: string,
): number {
  const purchased = Date.parse(purchasedAtIso);
  const asOf = Date.parse(asOfDateTimeIso);
  if (!Number.isFinite(purchased) || !Number.isFinite(asOf)) return 0;
  const ms = Math.max(0, asOf - purchased);
  return Math.floor(ms / (60 * 60 * 1000));
}

export function isWaitOverThreshold(
  hours: number,
  threshold: number = ADMIN_MANUAL_WAIT_HOURS_THRESHOLD,
): boolean {
  return hours > threshold;
}

export function formatHoursWaiting(hours: number): string {
  if (hours < 1) return "< 1 h";
  return `${hours} h`;
}

/**
 * Obligatorios: (Usuario o Correo) + Contraseña + Fecha de corte.
 * Perfil es opcional.
 */
export function canMarkDelivered(draft: ManualCredentialDraft): boolean {
  const hasIdentity =
    draft.usuario.trim().length > 0 || draft.correo.trim().length > 0;
  return (
    hasIdentity &&
    draft.contrasena.trim().length > 0 &&
    draft.fechaCorte.trim().length > 0
  );
}

/** Arma CredentialField[] no vacíos para el preview de CredentialFields. */
export function draftToCredentialFields(
  draft: ManualCredentialDraft,
): CredentialField[] {
  const fields: CredentialField[] = [];
  if (draft.usuario.trim()) {
    fields.push({ label: "Usuario", value: draft.usuario.trim() });
  }
  if (draft.correo.trim()) {
    fields.push({ label: "Correo", value: draft.correo.trim() });
  }
  if (draft.contrasena.trim()) {
    fields.push({ label: "Contraseña", value: draft.contrasena.trim() });
  }
  if (draft.perfil.trim()) {
    fields.push({ label: "Perfil", value: draft.perfil.trim() });
  }
  if (draft.fechaCorte.trim()) {
    fields.push({ label: "Fecha de corte", value: draft.fechaCorte.trim() });
  }
  return fields;
}
