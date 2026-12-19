"use client";

import { useCallback, useMemo, useState, useTransition } from "react";
import { toast } from "@/components/toast";
import { CredentialFields } from "@/features/order-confirmation/components/credential-fields";
import { deliverManualItemAction } from "@/features/entrega/actions/deliver-manual-item";
import { releaseFailedItemStockAction } from "@/features/entrega/actions/release-failed-item-stock";
import { retryFailedItemAction } from "@/features/entrega/actions/retry-failed-item";
import type { AdminOrderDeliveryItem } from "@/features/entrega/data/admin-queue";
import {
  ADMIN_CTA_CLASS,
  ADMIN_INPUT_CLASS,
  ADMIN_LINK_CLASS,
  ADMIN_SECONDARY_CTA_CLASS,
} from "../lib/admin-ui";
import {
  canMarkDelivered,
  draftToCredentialFields,
  EMPTY_CREDENTIAL_DRAFT,
  type ManualCredentialDraft,
} from "../lib/manual-delivery";
import { AdminDrawer } from "./admin-drawer";

function AdminManualDeliveryDrawer({
  itemId,
  orderCode,
  productTitle,
  clientLabel,
  onClose,
  onDelivered,
}: {
  itemId: string;
  orderCode: string;
  productTitle: string;
  clientLabel: string;
  onClose: () => void;
  onDelivered: () => void;
}) {
  const [draft, setDraft] = useState<ManualCredentialDraft>(EMPTY_CREDENTIAL_DRAFT);
  const [pendingAction, startTransition] = useTransition();

  const previewFields = useMemo(() => draftToCredentialFields(draft), [draft]);
  const canSubmit = canMarkDelivered(draft);

  const handleConfirm = useCallback(() => {
    if (!canMarkDelivered(draft)) {
      toast.error("Completá usuario o correo, contraseña y fecha de corte");
      return;
    }
    const fields = draftToCredentialFields(draft).map((field) => ({
      label: field.label,
      value: field.value,
    }));
    startTransition(async () => {
      const result = await deliverManualItemAction({ itemId, fields });
      if (!result.ok) {
        toast.error(`No se pudo completar (${result.error.code})`);
        return;
      }
      toast.success(`Credenciales enviadas a ${clientLabel}`);
      onDelivered();
      onClose();
    });
  }, [clientLabel, draft, itemId, onClose, onDelivered]);

  return (
    <AdminDrawer
      open
      title={`Entregar · ${orderCode}`}
      onClose={onClose}
      testId="admin-entrega-drawer"
      footer={
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:flex-wrap sm:justify-end">
          <button
            type="button"
            onClick={onClose}
            className={`${ADMIN_SECONDARY_CTA_CLASS} w-full sm:w-auto`}
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            disabled={!canSubmit || pendingAction}
            className={`${ADMIN_CTA_CLASS} w-full sm:w-auto`}
          >
            Marcar como entregado y notificar al cliente
          </button>
        </div>
      }
    >
      <div className="space-y-5">
        <section className="space-y-2 rounded-xl border border-surface bg-bg p-3">
          <p className="text-xs font-medium uppercase tracking-wide text-muted">Resumen</p>
          <p className="text-sm font-semibold text-text">{productTitle}</p>
          <p className="text-sm text-muted">{clientLabel}</p>
        </section>

        <section className="space-y-3">
          <p className="text-xs font-medium uppercase tracking-wide text-muted">Credenciales</p>
          <label className="block space-y-1.5">
            <span className="text-sm text-muted">Usuario</span>
            <input
              className={ADMIN_INPUT_CLASS}
              value={draft.usuario}
              onChange={(e) => setDraft((d) => ({ ...d, usuario: e.target.value }))}
              autoComplete="off"
            />
          </label>
          <label className="block space-y-1.5">
            <span className="text-sm text-muted">Correo</span>
            <input
              type="email"
              className={ADMIN_INPUT_CLASS}
              value={draft.correo}
              onChange={(e) => setDraft((d) => ({ ...d, correo: e.target.value }))}
              autoComplete="off"
            />
          </label>
          <label className="block space-y-1.5">
            <span className="text-sm text-muted">Contraseña</span>
            <input
              className={ADMIN_INPUT_CLASS}
              value={draft.contrasena}
              onChange={(e) => setDraft((d) => ({ ...d, contrasena: e.target.value }))}
              autoComplete="off"
            />
          </label>
          <label className="block space-y-1.5">
            <span className="text-sm text-muted">Perfil (opcional)</span>
            <input
              className={ADMIN_INPUT_CLASS}
              value={draft.perfil}
              onChange={(e) => setDraft((d) => ({ ...d, perfil: e.target.value }))}
              autoComplete="off"
            />
          </label>
          <label className="block space-y-1.5">
            <span className="text-sm text-muted">Fecha de corte</span>
            <input
              type="date"
              className={ADMIN_INPUT_CLASS}
              value={draft.fechaCorte}
              onChange={(e) => setDraft((d) => ({ ...d, fechaCorte: e.target.value }))}
            />
          </label>
          {!canSubmit ? (
            <p className="text-xs text-warning">
              Obligatorio: usuario o correo, contraseña y fecha de corte.
            </p>
          ) : null}
        </section>

        {previewFields.length > 0 ? (
          <section className="space-y-2">
            <p className="text-xs font-medium uppercase tracking-wide text-muted">
              Vista previa (cliente)
            </p>
            <CredentialFields
              fields={previewFields}
              showTitle
              testId="admin-entrega-credentials-preview"
            />
          </section>
        ) : null}
      </div>
    </AdminDrawer>
  );
}

/**
 * Acciones directas por ítem operativo del pedido unificado. Reutiliza las
 * mismas actions/allowlist que la cola de entregas: entregar credenciales,
 * reintentar fallos reintentables y liberar stock propio con motivo.
 */
export function AdminDeliveryActions({
  item,
  orderCode,
  clientLabel,
  onChanged,
}: {
  item: AdminOrderDeliveryItem;
  orderCode: string;
  clientLabel: string;
  onChanged: () => void;
}) {
  const [deliverOpen, setDeliverOpen] = useState(false);
  const [pendingAction, startTransition] = useTransition();

  const handleRetry = useCallback(() => {
    if (!window.confirm(`¿Reintentar la entrega de ${item.productTitle}?`)) {
      return;
    }
    startTransition(async () => {
      const result = await retryFailedItemAction({ itemId: item.id });
      if (!result.ok) {
        toast.error(`No se pudo completar (${result.error.code})`);
        return;
      }
      toast.success("Reintento encolado");
      onChanged();
    });
  }, [item.id, item.productTitle, onChanged]);

  const handleRelease = useCallback(() => {
    const reason = window.prompt(
      `Motivo para liberar el stock de ${item.productTitle} (obligatorio):`,
    );
    if (reason === null) return;
    startTransition(async () => {
      const result = await releaseFailedItemStockAction({
        itemId: item.id,
        reason,
      });
      if (!result.ok) {
        toast.error(`No se pudo completar (${result.error.code})`);
        return;
      }
      toast.success("Stock liberado con motivo registrado");
      onChanged();
    });
  }, [item.id, item.productTitle, onChanged]);

  if (item.fulfillmentStatus === "awaiting_manual") {
    if (item.deliveryType !== "manual") {
      return <span className="text-xs text-muted">En espera</span>;
    }
    return (
      <>
        <button
          type="button"
          className={ADMIN_LINK_CLASS}
          disabled={pendingAction}
          onClick={() => setDeliverOpen(true)}
        >
          Entregar
        </button>
        {deliverOpen ? (
          <AdminManualDeliveryDrawer
            itemId={item.id}
            orderCode={orderCode}
            productTitle={item.productTitle}
            clientLabel={clientLabel}
            onClose={() => setDeliverOpen(false)}
            onDelivered={onChanged}
          />
        ) : null}
      </>
    );
  }

  if (!item.canRetry && !item.canRelease) {
    return <span className="text-xs text-muted">Sin acción automática</span>;
  }

  return (
    <div className="flex flex-wrap gap-2">
      {item.canRetry ? (
        <button
          type="button"
          disabled={pendingAction}
          className={ADMIN_LINK_CLASS}
          onClick={handleRetry}
        >
          Reintentar
        </button>
      ) : null}
      {item.canRelease ? (
        <button
          type="button"
          disabled={pendingAction}
          className={ADMIN_LINK_CLASS}
          onClick={handleRelease}
        >
          Liberar stock
        </button>
      ) : null}
    </div>
  );
}
