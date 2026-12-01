"use client";

import { StatusModal } from "./status-modal";

export type AlertModalProps = {
  open: boolean;
  title: string;
  description: string;
  /** Label del botón primario (destructivo / acción). */
  confirmLabel: string;
  cancelLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
};

/**
 * Confirmación centrada (mock). Envuelve StatusModal en variante warning.
 * No ejecuta lógica de negocio: el caller mockea onConfirm (cerrar + toast, etc.).
 */
export function AlertModal({
  open,
  title,
  description,
  confirmLabel,
  cancelLabel = "Cancelar",
  onConfirm,
  onCancel,
}: AlertModalProps) {
  return (
    <StatusModal
      open={open}
      status="warning"
      title={title}
      description={description}
      primaryLabel={confirmLabel}
      secondaryLabel={cancelLabel}
      onPrimary={onConfirm}
      onSecondary={onCancel}
      blocking
    />
  );
}
