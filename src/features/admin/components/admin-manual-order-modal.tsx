"use client";

import { useCallback, useEffect, useId, useRef, useState, useTransition } from "react";
import {
  createManualOrderAction,
  findManualOrderBuyersAction,
  searchManualOrderVariantsAction,
} from "../actions/orders";
import type {
  ManualOrderBuyerOption,
  ManualOrderVariantOption,
} from "../application/manual-order-options";
import {
  ADMIN_CTA_CLASS,
  ADMIN_DANGER_CTA_CLASS,
  ADMIN_INPUT_CLASS,
  ADMIN_SECONDARY_CTA_CLASS,
} from "../lib/admin-ui";
import { PRICE_REGIONS, type PriceRegion } from "../../../lib/currency/region-pricing";
import { FULFILLMENT_TYPE_LABEL, PRICE_REGION_LABEL, ORDER_BUYER_TYPE_LABEL } from "../lib/manual-order-labels";
import { formatOrderAmount } from "../lib/order-format";
import { ConfigAlert } from "./admin-config-cards";
import { AdminCloseIcon } from "./admin-nav-icons";

type ManualLine = {
  key: string;
  variantId: string;
  label: string;
  fulfillmentType: string;
  quantity: number;
};

type AdminManualOrderModalProps = {
  open: boolean;
  onClose: () => void;
  onCreated: (message: string) => void;
};

/**
 * Alta manual de pedidos (S5): el cliente solo elige comprador, moneda, ítems y
 * cantidades. Los precios y totales los calcula el servidor vía
 * `createManualOrderAction`; acá nunca se escribe un precio.
 */
export function AdminManualOrderModal({ open, onClose, onCreated }: AdminManualOrderModalProps) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const [buyerType, setBuyerType] = useState<"guest" | "customer" | "reseller">("guest");
  const [guestEmail, setGuestEmail] = useState("");
  const [buyerEmail, setBuyerEmail] = useState("");
  const [buyerMatches, setBuyerMatches] = useState<ManualOrderBuyerOption[]>([]);
  const [buyerSearching, setBuyerSearching] = useState(false);
  const [selectedBuyer, setSelectedBuyer] = useState<ManualOrderBuyerOption | null>(null);
  const [currency, setCurrency] = useState<"BOB" | "USD">("BOB");
  const [priceRegion, setPriceRegion] = useState<PriceRegion | "">("");
  const [status, setStatus] = useState<"pending_payment" | "paid">("pending_payment");
  const [query, setQuery] = useState("");
  const [variantResults, setVariantResults] = useState<ManualOrderVariantOption[]>([]);
  const [variantSearching, setVariantSearching] = useState(false);
  const [lines, setLines] = useState<ManualLine[]>([]);
  const [error, setError] = useState<{ code: string; correlationId: string; fields?: Record<string, string[]> } | null>(null);
  const [isPending, startTransition] = useTransition();

  const reset = useCallback(() => {
    setBuyerType("guest");
    setGuestEmail("");
    setBuyerEmail("");
    setBuyerMatches([]);
    setSelectedBuyer(null);
    setCurrency("BOB");
    setPriceRegion("");
    setStatus("pending_payment");
    setQuery("");
    setVariantResults([]);
    setLines([]);
    setError(null);
  }, []);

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

  const handleSearchBuyer = useCallback(() => {
    if (buyerEmail.trim() === "") return;
    setBuyerSearching(true);
    startTransition(async () => {
      const result = await findManualOrderBuyersAction({ email: buyerEmail.trim() });
      setBuyerSearching(false);
      if (!result.ok) {
        setError({ code: result.error.code, correlationId: result.error.correlationId });
        return;
      }
      setError(null);
      setBuyerMatches(result.data);
      setSelectedBuyer(result.data[0] ?? null);
    });
  }, [buyerEmail]);

  const handleSearchVariants = useCallback(() => {
    if (query.trim() === "") return;
    setVariantSearching(true);
    startTransition(async () => {
      const result = await searchManualOrderVariantsAction({ q: query.trim() });
      setVariantSearching(false);
      if (!result.ok) {
        setError({ code: result.error.code, correlationId: result.error.correlationId });
        return;
      }
      setError(null);
      setVariantResults(result.data);
    });
  }, [query]);

  const addVariant = useCallback((option: ManualOrderVariantOption) => {
    setLines((prev) => {
      const existing = prev.find((line) => line.variantId === option.variantId);
      if (existing) {
        return prev.map((line) =>
          line.variantId === option.variantId ? { ...line, quantity: line.quantity + 1 } : line,
        );
      }
      return [
        ...prev,
        {
          key: option.variantId,
          variantId: option.variantId,
          label: `${option.productTitle} · ${option.variantName}`,
          fulfillmentType: option.fulfillmentType,
          quantity: 1,
        },
      ];
    });
  }, []);

  const updateQuantity = useCallback((variantId: string, quantity: number) => {
    setLines((prev) =>
      prev.map((line) =>
        line.variantId === variantId ? { ...line, quantity: Math.max(1, Math.min(999, quantity)) } : line,
      ),
    );
  }, []);

  const removeLine = useCallback((variantId: string) => {
    setLines((prev) => prev.filter((line) => line.variantId !== variantId));
  }, []);

  const handleSubmit = useCallback(
    (event: React.FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      if (lines.length === 0 || priceRegion === "") {
        setError({ code: "VALIDATION_FAILED", correlationId: "—" });
        return;
      }
      startTransition(async () => {
        const result = await createManualOrderAction({
          buyerType,
          guestEmail: buyerType === "guest" ? guestEmail.trim() : undefined,
          userId: buyerType === "guest" ? undefined : selectedBuyer?.userId,
          currency,
          priceRegion,
          status,
          lines: lines.map((line) => ({ variantId: line.variantId, quantity: line.quantity })),
        });
        if (!result.ok) {
          setError({
            code: result.error.code,
            correlationId: result.error.correlationId,
            fields: "fields" in result.error ? result.error.fields : undefined,
          });
          return;
        }
        setError(null);
        onCreated(`Pedido manual ${result.data.publicCode} creado (${formatOrderAmount(result.data.total, result.data.currency)}).`);
        reset();
      });
    },
    [buyerType, currency, priceRegion, guestEmail, lines, onCreated, reset, selectedBuyer, status],
  );

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="presentation">
      <div
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-testid="admin-manual-order-modal"
        className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl bg-surface p-5 shadow-elevate-lg focus:outline-none"
      >
        <div className="mb-4 flex items-start justify-between gap-3">
          <h2 id={titleId} className="text-xl font-semibold tracking-tight text-text">Nuevo pedido manual</h2>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg text-text hover:brightness-125">
            <AdminCloseIcon className="h-5 w-5" />
          </button>
        </div>

        {error ? (
          <div className="mb-4">
            <ConfigAlert tone="error">
              No se pudo crear el pedido ({error.code}
              {error.correlationId && error.correlationId !== "—" ? ` · ref. ${error.correlationId}` : ""}).
            </ConfigAlert>
          </div>
        ) : null}

        <form onSubmit={handleSubmit} className="space-y-5">
          <fieldset className="space-y-2">
            <legend className="text-xs font-medium uppercase tracking-wide text-muted">Comprador</legend>
            <div className="flex flex-wrap gap-2">
              {(["guest", "customer", "reseller"] as const).map((option) => (
                <button
                  key={option}
                  type="button"
                  onClick={() => {
                    setBuyerType(option);
                    setSelectedBuyer(null);
                    setBuyerMatches([]);
                  }}
                  className={
                    buyerType === option
                      ? "inline-flex min-h-11 items-center rounded-lg bg-action px-4 text-sm font-medium text-text"
                      : ADMIN_SECONDARY_CTA_CLASS
                  }
                >
                  {ORDER_BUYER_TYPE_LABEL[option]}
                </button>
              ))}
            </div>
            {buyerType === "guest" ? (
              <label className="flex flex-col gap-1.5 text-xs font-medium uppercase tracking-wide text-muted">
                Email del invitado
                <input
                  value={guestEmail}
                  onChange={(event) => setGuestEmail(event.target.value)}
                  inputMode="email"
                  maxLength={254}
                  placeholder="cliente@ejemplo.test"
                  className={ADMIN_INPUT_CLASS}
                />
              </label>
            ) : (
              <div className="space-y-2">
                <label className="flex flex-col gap-1.5 text-xs font-medium uppercase tracking-wide text-muted">
                  Email del usuario registrado
                  <div className="flex gap-2">
                    <input
                      value={buyerEmail}
                      onChange={(event) => setBuyerEmail(event.target.value)}
                      inputMode="email"
                      maxLength={254}
                      placeholder="usuario@ejemplo.test"
                      className={ADMIN_INPUT_CLASS}
                    />
                    <button type="button" onClick={handleSearchBuyer} disabled={buyerSearching} className={ADMIN_SECONDARY_CTA_CLASS}>
                      {buyerSearching ? "Buscando…" : "Buscar"}
                    </button>
                  </div>
                </label>
                {buyerMatches.length > 0 ? (
                  <div className="flex flex-wrap gap-2">
                    {buyerMatches.map((match) => (
                      <button
                        key={match.userId}
                        type="button"
                        onClick={() => setSelectedBuyer(match)}
                        className={
                          selectedBuyer?.userId === match.userId
                            ? "inline-flex min-h-11 items-center rounded-lg bg-action px-3 text-sm font-medium text-text"
                            : ADMIN_SECONDARY_CTA_CLASS
                        }
                      >
                        {match.email}
                      </button>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-muted">Buscá un usuario existente por email antes de crear el pedido.</p>
                )}
                {selectedBuyer ? (
                  <p className="text-xs text-text">Seleccionado: {selectedBuyer.email}</p>
                ) : null}
              </div>
            )}
          </fieldset>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1.5 text-xs font-medium uppercase tracking-wide text-muted">
              Moneda
              <select value={currency} onChange={(event) => setCurrency(event.target.value as "BOB" | "USD")} className={ADMIN_INPUT_CLASS}>
                <option value="BOB">BOB</option>
                <option value="USD">USD</option>
              </select>
            </label>
            <label className="flex flex-col gap-1.5 text-xs font-medium uppercase tracking-wide text-muted">
              Región de precio
              <select
                required
                value={priceRegion}
                onChange={(event) => setPriceRegion(PRICE_REGIONS.find((region) => region === event.target.value) ?? "")}
                className={ADMIN_INPUT_CLASS}
              >
                <option value="" disabled>
                  Elegí una región
                </option>
                {PRICE_REGIONS.map((region) => (
                  <option key={region} value={region}>
                    {PRICE_REGION_LABEL[region]}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1.5 text-xs font-medium uppercase tracking-wide text-muted">
              Estado inicial
              <select
                value={status}
                onChange={(event) => setStatus(event.target.value as "pending_payment" | "paid")}
                className={ADMIN_INPUT_CLASS}
              >
                <option value="pending_payment">Pendiente de pago</option>
                <option value="paid">Pagado</option>
              </select>
            </label>
          </div>

          <fieldset className="space-y-2">
            <legend className="text-xs font-medium uppercase tracking-wide text-muted">Ítems</legend>
            <div className="flex gap-2">
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                maxLength={120}
                placeholder="Buscar producto o variante"
                className={ADMIN_INPUT_CLASS}
              />
              <button type="button" onClick={handleSearchVariants} disabled={variantSearching} className={ADMIN_SECONDARY_CTA_CLASS}>
                {variantSearching ? "Buscando…" : "Buscar"}
              </button>
            </div>
            {variantResults.length > 0 ? (
              <ul className="max-h-48 space-y-1 overflow-y-auto rounded-lg border border-surface bg-bg p-2">
                {variantResults.map((option) => (
                  <li key={option.variantId}>
                    <button
                      type="button"
                      onClick={() => addVariant(option)}
                      className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-2 text-left text-sm text-text hover:bg-surface"
                    >
                      <span>{option.productTitle} · {option.variantName}</span>
                      <span className="text-xs text-muted">
                        {FULFILLMENT_TYPE_LABEL[option.fulfillmentType] ?? option.fulfillmentType}
                        {option.isEnabled ? "" : " · deshabilitada"}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
            {lines.length > 0 ? (
              <ul className="space-y-2">
                {lines.map((line) => (
                  <li key={line.key} className="flex flex-wrap items-center gap-2 rounded-lg border border-surface bg-bg px-3 py-2">
                    <span className="flex-1 text-sm text-text">{line.label}</span>
                    <input
                      type="number"
                      min={1}
                      max={999}
                      value={line.quantity}
                      onChange={(event) => updateQuantity(line.variantId, Number(event.target.value))}
                      aria-label={`Cantidad de ${line.label}`}
                      className="min-h-11 w-20 rounded-lg border border-surface bg-surface px-2 text-sm text-text"
                    />
                    <button type="button" onClick={() => removeLine(line.variantId)} className={ADMIN_DANGER_CTA_CLASS}>
                      Quitar
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-muted">Agregá al menos un ítem.</p>
            )}
          </fieldset>

          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" onClick={onClose} disabled={isPending} className={ADMIN_SECONDARY_CTA_CLASS}>
              Cancelar
            </button>
            <button type="submit" disabled={isPending} className={ADMIN_CTA_CLASS}>
              {isPending ? "Creando…" : "Crear pedido"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
