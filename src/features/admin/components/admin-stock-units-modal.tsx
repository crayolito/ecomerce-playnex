"use client";

import { useEffect, useId, useRef, useState, useTransition } from "react";
import { toast } from "@/components/toast";
import { listStockUnitsAction } from "../actions/inventory";
import { voidStockUnitAction } from "../actions/void-stock-unit";
import type { StockUnitDTO } from "../application/list-inventory";
import {
  ADMIN_CTA_CLASS,
  ADMIN_ICON_BTN_CLASS,
  ADMIN_INPUT_CLASS,
  ADMIN_SECONDARY_CTA_CLASS,
} from "../lib/admin-ui";
import { AdminCloseIcon } from "./admin-nav-icons";

type AdminStockUnitsModalProps = {
  open: boolean;
  onClose: () => void;
  variant: { variantId: string; label: string } | null;
  /** Releer conteos del inventario después de anular. */
  onVoided: () => void;
};

const STATUS_LABEL: Record<StockUnitDTO["status"], string> = {
  available: "Disponible",
  reserved: "Reservada",
  delivered: "Entregada",
  void: "Anulada",
};

/**
 * AC-INV-12 — anulación de una unidad `available` con motivo. La lista trae
 * solo estado y fechas (nunca el código ni el hash): el contenido no se puede
 * recuperar ni por la UI ni por el log.
 */
export function AdminStockUnitsModal({
  open,
  onClose,
  variant,
  onVoided,
}: AdminStockUnitsModalProps) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const [units, setUnits] = useState<StockUnitDTO[]>([]);
  const [loadError, setLoadError] = useState<{ code: string; correlationId: string } | null>(null);
  const [selectedUnitId, setSelectedUnitId] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [actionError, setActionError] = useState<{ code: string; correlationId: string } | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const [isPending, startTransition] = useTransition();

  const variantId = variant?.variantId ?? null;

  useEffect(() => {
    if (!open || !variantId) return;
    let cancelled = false;
    startTransition(async () => {
      const result = await listStockUnitsAction({ variantId, limit: 200 });
      if (cancelled) return;
      if (!result.ok) {
        setLoadError(result.error);
        setUnits([]);
        return;
      }
      setLoadError(null);
      setUnits(result.data);
    });
    return () => {
      cancelled = true;
    };
  }, [open, variantId, reloadToken]);

  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    panelRef.current?.focus();
    return () => {
      document.body.style.overflow = previous;
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape" && !isPending) onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose, isPending]);

  if (!open || !variant || !variantId) return null;

  const canSubmit = !isPending && selectedUnitId !== null && reason.trim().length > 0;

  function handleVoid() {
    if (!canSubmit || !selectedUnitId) return;
    const unitId = selectedUnitId;
    setActionError(null);
    startTransition(async () => {
      const result = await voidStockUnitAction({ unitId, reason });
      if (!result.ok) {
        setActionError(result.error);
        return;
      }
      toast.success("Unidad anulada");
      setSelectedUnitId(null);
      setReason("");
      setReloadToken((token) => token + 1);
      onVoided();
    });
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      data-testid="admin-stock-units-modal"
    >
      <button
        type="button"
        aria-label="Cerrar modal"
        className="absolute inset-0 bg-bg/80"
        onClick={isPending ? undefined : onClose}
      />
      <div
        ref={panelRef}
        tabIndex={-1}
        className="relative z-10 flex max-h-[min(40rem,calc(100dvh-2rem))] w-full max-w-lg flex-col gap-4 overflow-y-auto overscroll-contain rounded-xl border border-surface bg-surface p-5 shadow-elevate-lg outline-none motion-safe:animate-[pns-panel-in_200ms_cubic-bezier(0.23,1,0.32,1)]"
      >
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <h2 id={titleId} className="text-base font-semibold text-text sm:text-lg">
              Unidades de stock
            </h2>
            <p className="mt-1 truncate text-sm text-muted">{variant.label}</p>
          </div>
          <button
            type="button"
            aria-label="Cerrar"
            onClick={onClose}
            disabled={isPending}
            className={ADMIN_ICON_BTN_CLASS}
          >
            <AdminCloseIcon className="h-5 w-5" />
          </button>
        </div>

        {loadError ? (
          <p className="text-sm text-danger" role="alert">
            No se pudieron cargar las unidades ({loadError.code} · ref. {loadError.correlationId}).
          </p>
        ) : null}

        {isPending && units.length === 0 ? (
          <p className="text-sm text-muted" aria-live="polite">
            Cargando unidades…
          </p>
        ) : null}

        {!isPending && !loadError && units.length === 0 ? (
          <p className="text-sm text-muted">Esta variante no tiene unidades cargadas.</p>
        ) : null}

        {units.length > 0 ? (
          <ul className="divide-y divide-surface" data-testid="admin-stock-units-list">
            {units.map((unit) => (
              <li key={unit.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                <span className="min-w-0">
                  <span className="font-medium">{STATUS_LABEL[unit.status]}</span>
                  <span className="ml-2 text-xs text-muted tabular-nums">
                    {new Date(unit.createdAt).toLocaleString("es-BO")}
                  </span>
                  {unit.voidReason ? (
                    <span className="block text-xs text-muted">Motivo: {unit.voidReason}</span>
                  ) : null}
                </span>
                {unit.status === "available" ? (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedUnitId(unit.id);
                      setActionError(null);
                    }}
                    disabled={isPending}
                    className={ADMIN_SECONDARY_CTA_CLASS}
                  >
                    Anular
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        ) : null}

        {selectedUnitId ? (
          <div className="space-y-2 rounded-lg border border-surface p-3">
            <label htmlFor="void-reason" className="block text-xs font-medium uppercase tracking-wide text-muted">
              Motivo de la anulación
            </label>
            <textarea
              id="void-reason"
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              rows={2}
              maxLength={600}
              disabled={isPending}
              className={ADMIN_INPUT_CLASS}
              placeholder="Ej.: código duplicado en la importación"
            />
            {actionError ? (
              <p className="text-sm text-danger" role="alert">
                No se pudo anular ({actionError.code} · ref. {actionError.correlationId}).
              </p>
            ) : null}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setSelectedUnitId(null);
                  setReason("");
                }}
                disabled={isPending}
                className={ADMIN_SECONDARY_CTA_CLASS}
              >
                Cancelar
              </button>
              <button type="button" onClick={handleVoid} disabled={!canSubmit} className={ADMIN_CTA_CLASS}>
                {isPending ? "Anulando…" : "Confirmar anulación"}
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
