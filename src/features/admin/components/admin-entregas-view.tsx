"use client";

import { useCallback, useMemo, useState, useTransition } from "react";
import { toast } from "@/components/toast";
import { CredentialFields } from "@/features/order-confirmation/components/credential-fields";
import {
  deliverManualItemAction,
  deliverManualTopupItemAction,
} from "@/features/entrega/actions/deliver-manual-item";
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
import { AdminRefundFailedItemModal } from "./admin-refund-decision-modal";

export type AdminDeliveryStatusItem = {
  fulfillmentStatus: string;
  isProviderFailure?: boolean;
  refundStatus?: string | null;
};

const FULFILLMENT_STATUS_LABELS: Record<string, string> = {
  pending: "Pendiente",
  reserved: "Reservado",
  processing: "Procesando",
  delivered: "Entregado",
};

/** Copy operativo de entrega compartido por tabla, drawer y panel de fallos. */
export function adminDeliveryStatusLabel(item: AdminDeliveryStatusItem): string {
  if (item.refundStatus === "requested") return "Reembolso solicitado";
  if (item.refundStatus === "approved") return "Reembolso aprobado";
  if (item.refundStatus === "done") return "Reembolsado";
  if (item.fulfillmentStatus === "cancelled") return "Cancelado";
  if (item.fulfillmentStatus === "awaiting_manual") return "Pendiente manual";
  if (item.fulfillmentStatus === "failed") {
    return item.isProviderFailure
      ? "Fallo de proveedor · requiere reembolso"
      : "Fallo de entrega";
  }
  return FULFILLMENT_STATUS_LABELS[item.fulfillmentStatus] ?? item.fulfillmentStatus;
}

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

function AdminManualTopupDrawer({
  itemId,
  orderCode,
  productTitle,
  clientLabel,
  buyerInputFields,
  onClose,
  onDelivered,
}: {
  itemId: string;
  orderCode: string;
  productTitle: string;
  clientLabel: string;
  buyerInputFields: Array<{ label: string; value: string }>;
  onClose: () => void;
  onDelivered: () => void;
}) {
  const [reference, setReference] = useState("");
  const [pendingAction, startTransition] = useTransition();

  const handleConfirm = useCallback(() => {
    startTransition(async () => {
      const result = await deliverManualTopupItemAction({ itemId, reference });
      if (!result.ok) {
        toast.error(`No se pudo completar (${result.error.code})`);
        return;
      }
      toast.success(`Recarga confirmada para ${clientLabel}`);
      onDelivered();
      onClose();
    });
  }, [clientLabel, itemId, onClose, onDelivered, reference]);

  return (
    <AdminDrawer
      open
      title={`Confirmar recarga · ${orderCode}`}
      onClose={onClose}
      testId="admin-recarga-drawer"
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
            disabled={!reference.trim() || pendingAction}
            className={`${ADMIN_CTA_CLASS} w-full sm:w-auto`}
          >
            Confirmar y notificar al cliente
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
        {buyerInputFields.length > 0 ? (
          <section aria-labelledby="admin-recarga-buyer-input" className="space-y-2">
            <h3
              id="admin-recarga-buyer-input"
              className="text-xs font-medium uppercase tracking-wide text-muted"
            >
              Datos enviados por el comprador
            </h3>
            <dl className="space-y-2 rounded-xl border border-surface bg-bg p-3">
              {buyerInputFields.map((field) => (
                <div key={field.label} className="space-y-1">
                  <dt className="text-sm font-medium text-text">{field.label}</dt>
                  <dd className="break-words text-sm text-muted">{field.value}</dd>
                </div>
              ))}
            </dl>
          </section>
        ) : null}
        <label className="block space-y-1.5">
          <span className="text-sm text-muted">Referencia o confirmación de recarga</span>
          <textarea
            className={ADMIN_INPUT_CLASS}
            value={reference}
            onChange={(event) => setReference(event.target.value)}
            maxLength={2000}
            rows={4}
            aria-describedby="admin-recarga-reference-help"
          />
          <span id="admin-recarga-reference-help" className="text-xs text-muted">
            Se guardará en la entrega del pedido y se enviará por el chat.
          </span>
        </label>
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
  const [refundOpen, setRefundOpen] = useState(false);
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

  if (item.fulfillmentStatus === "cancelled" || item.refundStatus === "done") {
    return null;
  }

  if (item.fulfillmentStatus === "awaiting_manual") {
    if (item.deliveryType !== "manual") {
      return <span className="text-xs text-muted">En espera</span>;
    }
    if (item.manualFulfillmentType === "manual_topup") {
      return (
        <>
          <button
            type="button"
            className={ADMIN_LINK_CLASS}
            disabled={pendingAction}
            onClick={() => setDeliverOpen(true)}
          >
            Confirmar recarga
          </button>
          {deliverOpen ? (
            <AdminManualTopupDrawer
              itemId={item.id}
              orderCode={orderCode}
              productTitle={item.productTitle}
              clientLabel={clientLabel}
              buyerInputFields={item.buyerInputFields}
              onClose={() => setDeliverOpen(false)}
              onDelivered={onChanged}
            />
          ) : null}
        </>
      );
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

  const showWalletRefund = item.isProviderFailure && item.canWalletRefund;
  const showGuestExplanation = item.isProviderFailure && item.isGuestOrder;

  if (!item.canRetry && !item.canRelease && !showWalletRefund && !showGuestExplanation) {
    return <span className="text-xs text-muted">Sin acción automática</span>;
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      {showWalletRefund ? (
        <>
          <button
            type="button"
            disabled={pendingAction}
            aria-label={`Reembolsar a billetera: ${item.productTitle}`}
            className={ADMIN_LINK_CLASS}
            onClick={() => setRefundOpen(true)}
          >
            Reembolsar a billetera
          </button>
          <AdminRefundFailedItemModal
            open={refundOpen}
            orderItemId={item.id}
            orderCode={orderCode}
            productTitle={item.productTitle}
            onClose={() => setRefundOpen(false)}
            onRefunded={onChanged}
          />
        </>
      ) : null}
      {showGuestExplanation ? (
        <span className="text-xs text-muted">
          Pedido de invitado: coordinar el reembolso por el medio original.
        </span>
      ) : null}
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
