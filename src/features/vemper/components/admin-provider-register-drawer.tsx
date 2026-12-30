"use client";

import { useState, useTransition } from "react";
import {
  AdminDrawer,
  ADMIN_CTA_CLASS,
  ADMIN_INPUT_CLASS,
  ADMIN_SECONDARY_CTA_CLASS,
} from "@/features/admin";
import { registerProviderAction } from "../actions/register-provider";
import {
  buildProviderRegisterPayload,
  emptyProviderDraft,
  type ProviderCostCurrency,
  type ProviderRegisterDraft,
  type ProviderRegisterField,
} from "../lib/provider-register-draft";
import { actionErrorMessage } from "./provider-detail-copy";

type FieldErrors = Partial<Record<ProviderRegisterField, string>>;

/**
 * Drawer "Agregar proveedor" de `/admin/proveedores` (S1): da de alta la fila
 * `provider_accounts` vía `registerProviderAction`. La cuenta nace fail-closed
 * (`enabled=false`, sin saldo ni umbral): se completa desde la tarjeta.
 */
export function AdminProviderRegisterDrawer({
  open,
  onClose,
  onRegistered,
}: {
  open: boolean;
  onClose: () => void;
  onRegistered: (provider: string) => void;
}) {
  const [pending, startTransition] = useTransition();
  const [draft, setDraft] = useState<ProviderRegisterDraft>(emptyProviderDraft);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [actionError, setActionError] = useState<string | null>(null);

  const patch = <K extends keyof ProviderRegisterDraft>(key: K, value: ProviderRegisterDraft[K]) => {
    setDraft((current) => ({ ...current, [key]: value }));
    setFieldErrors((current) => ({ ...current, [key as ProviderRegisterField]: undefined }));
    setActionError(null);
  };

  const submit = () => {
    const validation = buildProviderRegisterPayload(draft);
    if (!validation.ok) {
      setFieldErrors(validation.errors);
      return;
    }
    startTransition(async () => {
      const response = await registerProviderAction(validation.payload);
      if (!response.ok) {
        setActionError(
          actionErrorMessage(response.error.code, response.error.correlationId),
        );
        return;
      }
      setDraft(emptyProviderDraft());
      setFieldErrors({});
      onRegistered(response.data.provider);
    });
  };

  return (
    <AdminDrawer
      open={open}
      title="Agregar proveedor"
      onClose={onClose}
      testId="admin-provider-register-drawer"
      footer={
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            className={ADMIN_SECONDARY_CTA_CLASS}
            disabled={pending}
            onClick={onClose}
          >
            Cancelar
          </button>
          <button
            type="button"
            className={ADMIN_CTA_CLASS}
            disabled={pending}
            onClick={submit}
          >
            {pending ? "Registrando…" : "Registrar proveedor"}
          </button>
        </div>
      }
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <p className="text-sm text-muted">
          La cuenta nace deshabilitada y sin saldo: después vas a habilitarla, fijar
          su umbral y sincronizar desde su tarjeta.
        </p>

        {actionError ? (
          <p role="alert" className="rounded-lg border border-danger/40 px-3 py-2 text-sm text-danger">
            {actionError}
          </p>
        ) : null}

        <label className="flex flex-col gap-1 text-xs text-muted">
          Clave del proveedor
          <input
            className={ADMIN_INPUT_CLASS}
            value={draft.provider}
            onChange={(event) => patch("provider", event.target.value)}
            placeholder="centralone"
            autoComplete="off"
            aria-label="Clave del proveedor"
            aria-invalid={Boolean(fieldErrors.provider)}
          />
          {fieldErrors.provider ? (
            <span role="alert" className="text-danger">
              {fieldErrors.provider}
            </span>
          ) : null}
        </label>

        <label className="flex flex-col gap-1 text-xs text-muted">
          Nombre visible
          <input
            className={ADMIN_INPUT_CLASS}
            value={draft.displayName}
            onChange={(event) => patch("displayName", event.target.value)}
            placeholder="Central One"
            autoComplete="off"
            aria-label="Nombre visible"
            aria-invalid={Boolean(fieldErrors.displayName)}
          />
          {fieldErrors.displayName ? (
            <span role="alert" className="text-danger">
              {fieldErrors.displayName}
            </span>
          ) : null}
        </label>

        <label className="flex flex-col gap-1 text-xs text-muted">
          Moneda de costo
          <select
            className={ADMIN_INPUT_CLASS}
            value={draft.costCurrency}
            onChange={(event) =>
              patch("costCurrency", event.target.value as ProviderCostCurrency)
            }
            aria-label="Moneda de costo"
          >
            <option value="CREDITS">CREDITS (ZonaMovie)</option>
            <option value="USD">USD (Central One / Hexz)</option>
          </select>
        </label>

        {draft.costCurrency === "CREDITS" ? (
          <label className="flex flex-col gap-1 text-xs text-muted">
            Tasa USD/crédito
            <input
              className={ADMIN_INPUT_CLASS}
              inputMode="decimal"
              value={draft.creditsUsdRate}
              onChange={(event) => patch("creditsUsdRate", event.target.value)}
              placeholder="0.010000"
              aria-label="Tasa USD/crédito"
              aria-invalid={Boolean(fieldErrors.creditsUsdRate)}
            />
            {fieldErrors.creditsUsdRate ? (
              <span role="alert" className="text-danger">
                {fieldErrors.creditsUsdRate}
              </span>
            ) : null}
          </label>
        ) : null}

        <label className="flex flex-col gap-1 text-xs text-muted">
          Intervalo de sync (min)
          <input
            className={ADMIN_INPUT_CLASS}
            inputMode="numeric"
            value={draft.syncIntervalMinutes}
            onChange={(event) => patch("syncIntervalMinutes", event.target.value)}
            placeholder="30"
            aria-label="Intervalo de sync en minutos"
            aria-invalid={Boolean(fieldErrors.syncIntervalMinutes)}
          />
          {fieldErrors.syncIntervalMinutes ? (
            <span role="alert" className="text-danger">
              {fieldErrors.syncIntervalMinutes}
            </span>
          ) : null}
        </label>

        <label className="flex flex-col gap-1 text-xs text-muted">
          Ventana de idempotencia (s, opcional)
          <input
            className={ADMIN_INPUT_CLASS}
            inputMode="numeric"
            value={draft.idempotencyWindowSeconds}
            onChange={(event) => patch("idempotencyWindowSeconds", event.target.value)}
            placeholder="vacío = sin ventana"
            aria-label="Ventana de idempotencia en segundos"
            aria-invalid={Boolean(fieldErrors.idempotencyWindowSeconds)}
          />
          {fieldErrors.idempotencyWindowSeconds ? (
            <span role="alert" className="text-danger">
              {fieldErrors.idempotencyWindowSeconds}
            </span>
          ) : null}
        </label>

        <label className="flex items-center gap-2 text-sm text-text">
          <input
            type="checkbox"
            checked={draft.hasWebhooks}
            onChange={(event) => patch("hasWebhooks", event.target.checked)}
            aria-label="El proveedor envía webhooks"
          />
          El proveedor envía webhooks (si no, se sondea con el tick)
        </label>
      </form>
    </AdminDrawer>
  );
}
