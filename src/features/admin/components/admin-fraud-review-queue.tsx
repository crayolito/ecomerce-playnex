"use client";

import { useId, useState, useTransition, type FormEvent } from "react";
import { toast } from "@/components/toast";
import type { ActionErrorShape } from "@/lib/errors/action-error";
import { ERROR_HTTP_STATUS, defaultTitleForCode } from "@/lib/errors/codes";
import { formatMoney } from "@/lib/currency/money";
import { isStoreCurrency } from "@/lib/currency/store-currency";
import type {
  ReviewQueuePage,
  ReviewQueueRow,
  TopupReviewQueuePage,
  TopupReviewQueueRow,
} from "../../antifraud/admin/dto";
import {
  fraudReviewReasonLabel,
  fraudSignalLabel,
  parseFraudReasonCodes,
  toSignalLabels,
  walletTopupStatusLabel,
  type FraudSignalContext,
} from "../../antifraud/admin/labels";
import {
  formatFrozenRate,
  formatQueueDate,
  formatUsdtAmount,
} from "../../antifraud/admin/format";
import {
  approveFraudHoldAction,
  approveFraudTopupAction,
  listFraudQueueAction,
  listFraudTopupQueueAction,
  rejectFraudHoldAction,
  rejectFraudTopupAction,
} from "../actions/antifraud-actions";
import {
  ADMIN_CTA_CLASS,
  ADMIN_DANGER_CTA_CLASS,
  ADMIN_INPUT_CLASS,
  ADMIN_SECONDARY_CTA_CLASS,
  ADMIN_SUBGROUP_CLASS,
} from "../lib/admin-ui";
import { ConfigAlert, ConfigGroup } from "./admin-config-cards";

type QueueError = ActionErrorShape["error"];
type RejectContext = "order" | "topup";

/** Mensaje legible por `code`/`fields`; nunca el código crudo del servidor. */
export function fraudQueueErrorMessage(
  error: QueueError,
  context: RejectContext = "order",
): string {
  if (error.fields?.reason) {
    return "El motivo debe tener entre 3 y 500 caracteres.";
  }
  if (error.fields?.cursor || error.fields?.limit) {
    return "No se pudo continuar la paginación; recargá la lista.";
  }

  switch (error.code) {
    case "FORBIDDEN":
      return "No tenés permiso para revisar esta cola.";
    case "UNAUTHENTICATED":
      return "Tu sesión venció; volvé a iniciar sesión.";
    case "RATE_LIMITED":
      return `Hiciste demasiadas acciones seguidas; esperá ${error.retryAfterSec ?? 60} s y reintentá.`;
    case "VALIDATION_FAILED":
      return context === "topup"
        ? "Revisá los datos de la recarga."
        : "Revisá los datos del pedido.";
    case "FRAUD_REASON_REQUIRED":
      return "Ingresá un motivo de al menos 3 caracteres.";
    case "FRAUD_NOT_IN_HOLD":
      return context === "topup"
        ? "La recarga ya no está en revisión; recargá la lista."
        : "El pedido ya no está en revisión; recargá la lista.";
    case "FRAUD_ALREADY_RESOLVED":
      return context === "topup"
        ? "La recarga ya fue resuelta; recargá la lista."
        : "El pedido ya fue resuelto; recargá la lista.";
    case "WALLET_TOPUP_NOT_FOUND":
      return "La recarga ya no existe; recargá la lista.";
    default: {
      const title = defaultTitleForCode(error.code);
      const status = ERROR_HTTP_STATUS[error.code];
      return status === undefined || status >= 500
        ? `${title} · ref. ${error.correlationId}`
        : title;
    }
  }
}

function validateRejectReason(reason: string): string | null {
  const trimmed = reason.trim();
  if (trimmed.length < 3 || trimmed.length > 500) {
    return "El motivo debe tener entre 3 y 500 caracteres.";
  }
  return null;
}

function formatOrderMoney(amount: string, currency: string): string {
  return isStoreCurrency(currency)
    ? formatMoney(amount, currency)
    : `${currency} ${amount}`;
}

function SignalChips({
  codes,
  context,
}: {
  codes: readonly string[];
  context: FraudSignalContext;
}) {
  const labels = toSignalLabels(codes, context);
  if (labels.length === 0) {
    return <span className="text-sm text-muted">Sin señales registradas</span>;
  }
  return (
    <ul className="flex flex-wrap gap-1.5" aria-label="Señales de riesgo">
      {labels.map((item) => (
        <li
          key={item.code}
          className="inline-flex items-center rounded-md border border-surface bg-bg px-2 py-0.5 text-xs font-medium text-text"
          title={fraudSignalLabel(item.code, context)}
        >
          {item.label}
        </li>
      ))}
    </ul>
  );
}

function QueueLoadAlert({
  message,
  onRetry,
  pending,
}: {
  message: string;
  onRetry: () => void;
  pending: boolean;
}) {
  return (
    <div className="space-y-2">
      <ConfigAlert tone="error">{message}</ConfigAlert>
      <button
        type="button"
        onClick={onRetry}
        disabled={pending}
        className={ADMIN_SECONDARY_CTA_CLASS}
      >
        {pending ? "Cargando…" : "Reintentar"}
      </button>
    </div>
  );
}

type OrdersQueueProps = {
  initial: ReviewQueuePage | null;
  initialLoadError?: QueueError | null;
};

function OrdersQueue({ initial, initialLoadError = null }: OrdersQueueProps) {
  const baseId = useId();
  const [items, setItems] = useState<ReviewQueueRow[]>(initial?.items ?? []);
  const [nextCursor, setNextCursor] = useState<string | null>(
    initial?.nextCursor ?? null,
  );
  const [hasSnapshot, setHasSnapshot] = useState(initial !== null);
  const [loadError, setLoadError] = useState<string | null>(
    initialLoadError ? fraudQueueErrorMessage(initialLoadError, "order") : null,
  );
  const [actionError, setActionError] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<
    "approve" | "reject" | "more" | "refresh" | null
  >(null);
  const [rejecting, setRejecting] = useState<{
    orderId: string;
    reason: string;
    error: string | null;
  } | null>(null);
  const [pending, startTransition] = useTransition();

  const refresh = async (): Promise<void> => {
    const result = await listFraudQueueAction({});
    if (!result.ok) {
      setLoadError(fraudQueueErrorMessage(result.error, "order"));
      return;
    }
    setItems(result.data.items);
    setNextCursor(result.data.nextCursor);
    setHasSnapshot(true);
    setLoadError(null);
  };

  const handleApprove = (row: ReviewQueueRow) => {
    if (pending) return;
    startTransition(async () => {
      setBusyId(row.orderId);
      setBusyAction("approve");
      setActionError(null);
      try {
        const result = await approveFraudHoldAction({ orderId: row.orderId });
        if (!result.ok) {
          setActionError(fraudQueueErrorMessage(result.error, "order"));
          return;
        }
        setRejecting(null);
        const message = `Pedido ${row.publicCode} aprobado.`;
        setAnnouncement(message);
        toast.success(message);
        await refresh();
      } finally {
        setBusyId(null);
        setBusyAction(null);
      }
    });
  };

  const handleReject = (event: FormEvent, row: ReviewQueueRow) => {
    event.preventDefault();
    if (pending) return;
    const reason = rejecting?.orderId === row.orderId ? rejecting.reason : "";
    const localError = validateRejectReason(reason);
    if (localError) {
      setRejecting({ orderId: row.orderId, reason, error: localError });
      return;
    }
    const trimmed = reason.trim();
    startTransition(async () => {
      setBusyId(row.orderId);
      setBusyAction("reject");
      setActionError(null);
      try {
        const result = await rejectFraudHoldAction({
          orderId: row.orderId,
          reason: trimmed,
        });
        if (!result.ok) {
          setRejecting({
            orderId: row.orderId,
            reason,
            error: fraudQueueErrorMessage(result.error, "order"),
          });
          return;
        }
        setRejecting(null);
        const message = `Pedido ${row.publicCode} rechazado.`;
        setAnnouncement(message);
        toast.success(message);
        await refresh();
      } finally {
        setBusyId(null);
        setBusyAction(null);
      }
    });
  };

  const handleMore = () => {
    if (pending || !nextCursor) return;
    startTransition(async () => {
      setBusyAction("more");
      setActionError(null);
      try {
        const result = await listFraudQueueAction({ cursor: nextCursor });
        if (!result.ok) {
          setLoadError(fraudQueueErrorMessage(result.error, "order"));
          return;
        }
        const known = new Set(items.map((item) => item.orderId));
        setItems([
          ...items,
          ...result.data.items.filter((item) => !known.has(item.orderId)),
        ]);
        setNextCursor(result.data.nextCursor);
      } finally {
        setBusyAction(null);
      }
    });
  };

  const handleRetry = () => {
    if (pending) return;
    startTransition(async () => {
      setBusyAction("refresh");
      setActionError(null);
      try {
        await refresh();
      } finally {
        setBusyAction(null);
      }
    });
  };

  return (
    <section
      aria-labelledby={`${baseId}-title`}
      className="space-y-3"
      data-testid="admin-fraud-orders-queue"
    >
      <div className="space-y-1">
        <h3
          id={`${baseId}-title`}
          className="text-base font-semibold tracking-tight text-text"
        >
          Pedidos en revisión
        </h3>
        <p className="text-sm leading-relaxed text-muted">
          Pedidos demorados, retenidos o con evaluación fallida. Aprobar libera el
          pedido; rechazar exige un motivo y conserva el reembolso existente.
        </p>
      </div>

      <p role="status" aria-live="polite" className="text-sm text-muted">
        {announcement}
      </p>

      {loadError ? (
        <QueueLoadAlert
          message={loadError}
          onRetry={handleRetry}
          pending={pending && busyAction === "refresh"}
        />
      ) : null}

      {actionError ? <ConfigAlert tone="error">{actionError}</ConfigAlert> : null}

      {hasSnapshot && items.length === 0 ? (
        <p className="text-sm text-muted">No hay pedidos en revisión.</p>
      ) : null}

      {pending && busyAction === "more" ? (
        <p role="status" aria-live="polite" className="text-sm text-muted">
          Cargando más pedidos…
        </p>
      ) : null}

      {items.length > 0 ? (
        <ul className="space-y-3" aria-busy={pending}>
          {items.map((row) => {
            const rejectingRow = rejecting?.orderId === row.orderId;
            const rowBusy = busyId === row.orderId;
            return (
              <li key={row.orderId} className={ADMIN_SUBGROUP_CLASS}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <p className="font-medium text-text">
                      Pedido {row.publicCode}
                    </p>
                    <p className="text-xs text-muted">
                      Fecha:{" "}
                      <span className="tabular-nums">
                        {formatQueueDate(row.decidedAt)}
                      </span>
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => handleApprove(row)}
                      disabled={pending}
                      aria-label={`Aprobar pedido ${row.publicCode}`}
                      className={ADMIN_CTA_CLASS}
                    >
                      {rowBusy && busyAction === "approve"
                        ? "Aprobando…"
                        : "Aprobar"}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setActionError(null);
                        setRejecting(
                          rejectingRow
                            ? null
                            : { orderId: row.orderId, reason: "", error: null },
                        );
                      }}
                      disabled={pending}
                      aria-label={`Rechazar pedido ${row.publicCode}`}
                      aria-expanded={rejectingRow}
                      className={ADMIN_DANGER_CTA_CLASS}
                    >
                      Rechazar
                    </button>
                  </div>
                </div>

                <dl className="grid grid-cols-1 gap-2 text-sm sm:grid-cols-2 lg:grid-cols-4">
                  <div>
                    <dt className="text-xs text-muted">Estado de revisión</dt>
                    <dd className="font-medium text-text">
                      {fraudReviewReasonLabel(row.kind, row.outcome)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted">Moneda / total</dt>
                    <dd className="tabular-nums text-text">
                      {row.currency} · {formatOrderMoney(row.total, row.currency)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted">Equivalente en Bs</dt>
                    <dd className="tabular-nums text-text">
                      {row.amountBob
                        ? formatMoney(row.amountBob, "BOB")
                        : "Sin dato"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted">Puntaje</dt>
                    <dd className="tabular-nums text-text">
                      {row.score === null ? "Sin puntaje" : row.score}
                    </dd>
                  </div>
                </dl>

                <div className="space-y-1">
                  <p className="text-xs text-muted">Señales visibles</p>
                  <SignalChips codes={row.signalCodes} context="order" />
                </div>

                {rejectingRow ? (
                  <form
                    onSubmit={(event) => handleReject(event, row)}
                    className="space-y-2 border-t border-surface pt-3"
                  >
                    <div className="flex flex-col gap-1.5">
                      <label
                        htmlFor={`${baseId}-reject-order-${row.orderId}`}
                        className="text-sm font-medium text-text"
                      >
                        Motivo del rechazo
                      </label>
                      <textarea
                        id={`${baseId}-reject-order-${row.orderId}`}
                        value={rejecting.reason}
                        onChange={(event) =>
                          setRejecting({
                            orderId: row.orderId,
                            reason: event.target.value,
                            error: null,
                          })
                        }
                        rows={2}
                        maxLength={500}
                        required
                        disabled={pending}
                        aria-describedby={`${baseId}-reject-order-help-${row.orderId}`}
                        aria-invalid={rejecting.error !== null}
                        className={ADMIN_INPUT_CLASS}
                      />
                      <p
                        id={`${baseId}-reject-order-help-${row.orderId}`}
                        className="text-xs text-muted"
                      >
                        Entre 3 y 500 caracteres.
                      </p>
                    </div>
                    {rejecting.error ? (
                      <p role="alert" className="text-sm text-danger">
                        {rejecting.error}
                      </p>
                    ) : null}
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="submit"
                        disabled={pending}
                        aria-label={`Confirmar rechazo del pedido ${row.publicCode}`}
                        className={ADMIN_DANGER_CTA_CLASS}
                      >
                        {rowBusy && busyAction === "reject"
                          ? "Rechazando…"
                          : "Confirmar rechazo"}
                      </button>
                      <button
                        type="button"
                        onClick={() => setRejecting(null)}
                        disabled={pending}
                        className={ADMIN_SECONDARY_CTA_CLASS}
                      >
                        Cancelar
                      </button>
                    </div>
                  </form>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}

      {nextCursor ? (
        <button
          type="button"
          onClick={handleMore}
          disabled={pending}
          aria-label="Ver más pedidos en revisión"
          className={ADMIN_CTA_CLASS}
        >
          {pending && busyAction === "more" ? "Cargando…" : "Ver más"}
        </button>
      ) : null}
    </section>
  );
}

type TopupsQueueProps = {
  initial: TopupReviewQueuePage | null;
  initialLoadError?: QueueError | null;
};

function TopupsQueue({ initial, initialLoadError = null }: TopupsQueueProps) {
  const baseId = useId();
  const [items, setItems] = useState<TopupReviewQueueRow[]>(
    initial?.items ?? [],
  );
  const [nextCursor, setNextCursor] = useState<string | null>(
    initial?.nextCursor ?? null,
  );
  const [hasSnapshot, setHasSnapshot] = useState(initial !== null);
  const [loadError, setLoadError] = useState<string | null>(
    initialLoadError ? fraudQueueErrorMessage(initialLoadError, "topup") : null,
  );
  const [actionError, setActionError] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<
    "approve" | "reject" | "more" | "refresh" | null
  >(null);
  const [rejecting, setRejecting] = useState<{
    topupId: string;
    reason: string;
    error: string | null;
  } | null>(null);
  const [pending, startTransition] = useTransition();

  const refresh = async (): Promise<void> => {
    const result = await listFraudTopupQueueAction({});
    if (!result.ok) {
      setLoadError(fraudQueueErrorMessage(result.error, "topup"));
      return;
    }
    setItems(result.data.items);
    setNextCursor(result.data.nextCursor);
    setHasSnapshot(true);
    setLoadError(null);
  };

  const handleApprove = (row: TopupReviewQueueRow) => {
    if (pending) return;
    startTransition(async () => {
      setBusyId(row.topupId);
      setBusyAction("approve");
      setActionError(null);
      try {
        const result = await approveFraudTopupAction({ topupId: row.topupId });
        if (!result.ok) {
          setActionError(fraudQueueErrorMessage(result.error, "topup"));
          return;
        }
        setRejecting(null);
        const message =
          result.data.status === "already_confirmed"
            ? "La recarga ya estaba confirmada; no se duplicó el crédito."
            : `Recarga de ${row.userEmail} aprobada y acreditada.`;
        setAnnouncement(message);
        toast.success(message);
        await refresh();
      } finally {
        setBusyId(null);
        setBusyAction(null);
      }
    });
  };

  const handleReject = (event: FormEvent, row: TopupReviewQueueRow) => {
    event.preventDefault();
    if (pending) return;
    const reason = rejecting?.topupId === row.topupId ? rejecting.reason : "";
    const localError = validateRejectReason(reason);
    if (localError) {
      setRejecting({ topupId: row.topupId, reason, error: localError });
      return;
    }
    const trimmed = reason.trim();
    startTransition(async () => {
      setBusyId(row.topupId);
      setBusyAction("reject");
      setActionError(null);
      try {
        const result = await rejectFraudTopupAction({
          topupId: row.topupId,
          reason: trimmed,
        });
        if (!result.ok) {
          setRejecting({
            topupId: row.topupId,
            reason,
            error: fraudQueueErrorMessage(result.error, "topup"),
          });
          return;
        }
        setRejecting(null);
        const message = `Recarga de ${row.userEmail} rechazada.`;
        setAnnouncement(message);
        toast.success(message);
        await refresh();
      } finally {
        setBusyId(null);
        setBusyAction(null);
      }
    });
  };

  const handleMore = () => {
    if (pending || !nextCursor) return;
    startTransition(async () => {
      setBusyAction("more");
      setActionError(null);
      try {
        const result = await listFraudTopupQueueAction({ cursor: nextCursor });
        if (!result.ok) {
          setLoadError(fraudQueueErrorMessage(result.error, "topup"));
          return;
        }
        const known = new Set(items.map((item) => item.topupId));
        setItems([
          ...items,
          ...result.data.items.filter((item) => !known.has(item.topupId)),
        ]);
        setNextCursor(result.data.nextCursor);
      } finally {
        setBusyAction(null);
      }
    });
  };

  const handleRetry = () => {
    if (pending) return;
    startTransition(async () => {
      setBusyAction("refresh");
      setActionError(null);
      try {
        await refresh();
      } finally {
        setBusyAction(null);
      }
    });
  };

  return (
    <section
      aria-labelledby={`${baseId}-title`}
      className="space-y-3"
      data-testid="admin-fraud-topups-queue"
    >
      <div className="space-y-1">
        <h3
          id={`${baseId}-title`}
          className="text-base font-semibold tracking-tight text-text"
        >
          Recargas en revisión
        </h3>
        <p className="text-sm leading-relaxed text-muted">
          Recargas de billetera retenidas por antifraude. Aprobar acredita el
          monto en bolivianos; rechazar exige un motivo y no genera crédito.
        </p>
      </div>

      <p role="status" aria-live="polite" className="text-sm text-muted">
        {announcement}
      </p>

      {loadError ? (
        <QueueLoadAlert
          message={loadError}
          onRetry={handleRetry}
          pending={pending && busyAction === "refresh"}
        />
      ) : null}

      {actionError ? <ConfigAlert tone="error">{actionError}</ConfigAlert> : null}

      {hasSnapshot && items.length === 0 ? (
        <p className="text-sm text-muted">No hay recargas en revisión.</p>
      ) : null}

      {pending && busyAction === "more" ? (
        <p role="status" aria-live="polite" className="text-sm text-muted">
          Cargando más recargas…
        </p>
      ) : null}

      {items.length > 0 ? (
        <ul className="space-y-3" aria-busy={pending}>
          {items.map((row) => {
            const rejectingRow = rejecting?.topupId === row.topupId;
            const rowBusy = busyId === row.topupId;
            const reasonCodes = parseFraudReasonCodes(row.reviewReason);
            return (
              <li key={row.topupId} className={ADMIN_SUBGROUP_CLASS}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <p className="break-all font-medium text-text">
                      {row.userEmail}
                    </p>
                    <p className="break-all text-xs text-muted">
                      Usuario: <span className="font-mono">{row.userId}</span>
                    </p>
                    <p className="text-xs text-muted">
                      Fecha:{" "}
                      <span className="tabular-nums">
                        {formatQueueDate(row.createdAt)}
                      </span>
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => handleApprove(row)}
                      disabled={pending}
                      aria-label={`Aprobar recarga de ${row.userEmail}`}
                      className={ADMIN_CTA_CLASS}
                    >
                      {rowBusy && busyAction === "approve"
                        ? "Aprobando…"
                        : "Aprobar"}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setActionError(null);
                        setRejecting(
                          rejectingRow
                            ? null
                            : { topupId: row.topupId, reason: "", error: null },
                        );
                      }}
                      disabled={pending}
                      aria-label={`Rechazar recarga de ${row.userEmail}`}
                      aria-expanded={rejectingRow}
                      className={ADMIN_DANGER_CTA_CLASS}
                    >
                      Rechazar
                    </button>
                  </div>
                </div>

                <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
                  <div>
                    <dt className="text-xs text-muted">A acreditar</dt>
                    <dd className="tabular-nums font-medium text-text">
                      {formatMoney(row.amountUsd, "USD")}
                    </dd>
                    <dd className="text-xs tabular-nums text-muted">
                      ≈ {formatMoney(row.amountBob, "BOB")}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted">Monto USDT</dt>
                    <dd className="tabular-nums text-text">
                      {formatUsdtAmount(row.amountUsdtExpected)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted">Tasa congelada</dt>
                    <dd className="tabular-nums text-text">
                      {formatFrozenRate(row.fxRateToBob)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted">Estado</dt>
                    <dd className="font-medium text-text">
                      {walletTopupStatusLabel(row.status)}
                    </dd>
                  </div>
                </dl>

                <div className="grid grid-cols-1 gap-2 text-sm sm:grid-cols-2">
                  <div className="space-y-1">
                    <p className="text-xs text-muted">Motivo / señales</p>
                    <SignalChips codes={reasonCodes} context="topup" />
                  </div>
                  <div className="space-y-1">
                    <p className="text-xs text-muted">IP de creación</p>
                    <p className="tabular-nums text-text">
                      {row.createdIp ?? "Sin registro"}
                    </p>
                  </div>
                </div>

                {rejectingRow ? (
                  <form
                    onSubmit={(event) => handleReject(event, row)}
                    className="space-y-2 border-t border-surface pt-3"
                  >
                    <div className="flex flex-col gap-1.5">
                      <label
                        htmlFor={`${baseId}-reject-topup-${row.topupId}`}
                        className="text-sm font-medium text-text"
                      >
                        Motivo del rechazo
                      </label>
                      <textarea
                        id={`${baseId}-reject-topup-${row.topupId}`}
                        value={rejecting.reason}
                        onChange={(event) =>
                          setRejecting({
                            topupId: row.topupId,
                            reason: event.target.value,
                            error: null,
                          })
                        }
                        rows={2}
                        maxLength={500}
                        required
                        disabled={pending}
                        aria-describedby={`${baseId}-reject-topup-help-${row.topupId}`}
                        aria-invalid={rejecting.error !== null}
                        className={ADMIN_INPUT_CLASS}
                      />
                      <p
                        id={`${baseId}-reject-topup-help-${row.topupId}`}
                        className="text-xs text-muted"
                      >
                        Entre 3 y 500 caracteres. La devolución del USDT se
                        gestiona manualmente en Binance.
                      </p>
                    </div>
                    {rejecting.error ? (
                      <p role="alert" className="text-sm text-danger">
                        {rejecting.error}
                      </p>
                    ) : null}
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="submit"
                        disabled={pending}
                        aria-label={`Confirmar rechazo de la recarga de ${row.userEmail}`}
                        className={ADMIN_DANGER_CTA_CLASS}
                      >
                        {rowBusy && busyAction === "reject"
                          ? "Rechazando…"
                          : "Confirmar rechazo"}
                      </button>
                      <button
                        type="button"
                        onClick={() => setRejecting(null)}
                        disabled={pending}
                        className={ADMIN_SECONDARY_CTA_CLASS}
                      >
                        Cancelar
                      </button>
                    </div>
                  </form>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}

      {nextCursor ? (
        <button
          type="button"
          onClick={handleMore}
          disabled={pending}
          aria-label="Ver más recargas en revisión"
          className={ADMIN_CTA_CLASS}
        >
          {pending && busyAction === "more" ? "Cargando…" : "Ver más"}
        </button>
      ) : null}
    </section>
  );
}

export type AdminFraudReviewQueueProps = {
  initialOrders: ReviewQueuePage | null;
  ordersError?: QueueError | null;
  initialTopups: TopupReviewQueuePage | null;
  topupsError?: QueueError | null;
};

/**
 * Cola de revisión antifraude (pedidos + recargas). La primera página llega del
 * Server Component; la paginación y las acciones pasan por las Server Actions
 * admin con authz, rate limit, validación y `audit_log`.
 */
export function AdminFraudReviewQueue({
  initialOrders,
  ordersError = null,
  initialTopups,
  topupsError = null,
}: AdminFraudReviewQueueProps) {
  return (
    <ConfigGroup
      title="Cola de revisión"
      description="Revisá manualmente los pedidos y las recargas que el antifraude retuvo. La lista se actualiza por página y tras cada decisión."
    >
      <div className="space-y-6">
        <OrdersQueue
          initial={initialOrders}
          initialLoadError={ordersError}
        />
        <TopupsQueue
          initial={initialTopups}
          initialLoadError={topupsError}
        />
      </div>
    </ConfigGroup>
  );
}
