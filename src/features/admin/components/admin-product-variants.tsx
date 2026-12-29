"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
  type DragEvent,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import { AlertModal } from "@/components/alert-modal";
import { toast } from "@/components/toast";
import { defaultTitleForCode } from "@/lib/errors/codes";
import { importStockAction } from "../actions/import-stock";
import {
  createVariantAction,
  deleteVariantAction,
  listVariantsAction,
  reorderVariantsAction,
  updateVariantAction,
} from "../actions/variant-actions";
import type { ProductRowDTO, VariantRowDTO } from "../data/catalog-admin-ops";
import {
  SLOT_KEYS,
  buildVariantPayload,
  editsStockQuantity,
  emptyVariantDraft,
  formatPreviewMoney,
  previewSlotPrice,
  variantDraftFromRow,
  type SlotDraft,
  type SlotKey,
  type VariantDraft,
} from "../lib/admin-product-draft";
import {
  ADMIN_CTA_CLASS,
  ADMIN_DANGER_CTA_CLASS,
  ADMIN_INPUT_CLASS,
  ADMIN_REORDER_BTN_CLASS,
  ADMIN_SECONDARY_CTA_CLASS,
} from "../lib/admin-ui";
import { ConfigAlert } from "./admin-config-cards";
import { AdminImportModal, type ImportSubmitInput } from "./admin-import-modal";
import { AdminSortIcon } from "./admin-nav-icons";
import { AdminStockUnitsModal } from "./admin-stock-units-modal";

function errorLine(error: { code: string; correlationId: string }): string {
  return `${error.code}: ${defaultTitleForCode(error.code)} · ref. ${error.correlationId}`;
}

function slotLabel(slot: VariantRowDTO["slots"][keyof VariantRowDTO["slots"]]): string | null {
  if (!slot) return null;
  return slot.mode === "manual" ? `USD ${slot.amount}` : `+${slot.marginPct}% (USD)`;
}

function draftsEqual(a: VariantDraft, b: VariantDraft): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function stockLabel(variant: VariantRowDTO): string {
  if (variant.fulfillmentType === "own_stock") {
    return variant.availableUnits === null ? "—" : String(variant.availableUnits);
  }
  if (variant.fulfillmentType === "manual_chat") {
    return variant.stockQuantity === null ? "Sin tope" : String(variant.stockQuantity);
  }
  if (variant.isProvider) {
    return variant.providerStock === null ? "—" : String(variant.providerStock);
  }
  return "—";
}

/**
 * AC-PROD-07..09 — variantes del producto estilo Shopify: listado real con orden por
 * arrastre (persistido con `reorderVariantsAction`), alta/edición limpia (costo USD y
 * margen con precio en vivo), habilitar/deshabilitar, eliminar con confirmación e
 * importar stock. El tipo de entrega lo define el producto; las variantes nuevas
 * nacen deshabilitadas.
 */
export function AdminProductVariants({
  productId,
  manualFulfillmentType,
  onDirtyChange,
  registerSaveHandler,
  usdToBobRate = null,
  priceRoundingStep = "1",
}: {
  productId: string;
  manualFulfillmentType: ProductRowDTO["manualFulfillmentType"];
  onDirtyChange?: (dirty: boolean) => void;
  registerSaveHandler?: (handler: (() => Promise<boolean>) | null) => void;
  usdToBobRate?: string | null;
  priceRoundingStep?: string;
}) {
  const [rows, setRows] = useState<VariantRowDTO[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [editing, setEditing] = useState<VariantRowDTO | "new" | null>(null);
  const [draft, setDraft] = useState<VariantDraft>(() => emptyVariantDraft());
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const [reloadKey, setReloadKey] = useState(0);
  const [pending, startTransition] = useTransition();
  const [unitsFor, setUnitsFor] = useState<{ variantId: string; label: string } | null>(null);
  const [importFor, setImportFor] = useState<{ variantId: string; label: string } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<VariantRowDTO | null>(null);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);

  const baseline = useMemo(() => {
    if (editing === null) return null;
    if (editing === "new") return emptyVariantDraft();
    return variantDraftFromRow(editing);
  }, [editing]);

  const dirty = editing !== null && baseline !== null && !draftsEqual(draft, baseline);

  const isProviderEditing = editing !== null && editing !== "new" && editing.isProvider;
  const isSingleAutomatic =
    manualFulfillmentType === "account_pool" || manualFulfillmentType === "code_pool";
  const usesStockQuantity = editsStockQuantity(manualFulfillmentType, editing);
  const autoOpenedRef = useRef(false);

  useEffect(() => {
    if (isSingleAutomatic) autoOpenedRef.current = false;
  }, [isSingleAutomatic]);

  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);

  useEffect(() => {
    let active = true;
    void (async () => {
      const result = await listVariantsAction({ productId });
      if (!active) return;
      if (!result.ok) {
        setLoadError(errorLine(result.error));
        return;
      }
      setLoadError(null);
      setRows(result.data);
      if (isSingleAutomatic && !autoOpenedRef.current && result.data[0]) {
        autoOpenedRef.current = true;
        setEditing(result.data[0]);
        setDraft(variantDraftFromRow(result.data[0]));
        setError(null);
        setFieldErrors({});
      }
    })();
    return () => {
      active = false;
    };
  }, [productId, reloadKey, isSingleAutomatic]);

  const reload = () => setReloadKey((value) => value + 1);

  const openEdit = (variant: VariantRowDTO) => {
    setEditing(variant);
    setDraft(variantDraftFromRow(variant));
    setError(null);
    setFieldErrors({});
  };

  const persistEditing = async (): Promise<boolean> => {
    if (editing === null) return true;
    setError(null);
    setFieldErrors({});
    const built = buildVariantPayload(draft, {
      withStockQuantity: usesStockQuantity,
    });
    if (!built.ok) {
      setError(built.message);
      return false;
    }
    const payload = built.payload;
    // Reenviar un tope heredado sin cambios pisaría las compras hechas mientras se editaba.
    if (isSingleAutomatic && editing !== "new" && payload.stockQuantity === editing.stockQuantity) {
      delete payload.stockQuantity;
    }

    if (editing === "new") {
      const result = await createVariantAction({ productId, ...payload });
      if (!result.ok) {
        setFieldErrors(result.error.fields ?? {});
        setError(errorLine(result.error));
        return false;
      }
      toast.success("Variante creada");
      setEditing(null);
      reload();
      return true;
    }

    const result = await updateVariantAction({
      id: editing.id,
      name: payload.name,
      isEnabled: payload.isEnabled,
      ...(payload.slots ? { slots: payload.slots } : {}),
      ...(editing.isProvider
        ? {}
        : {
            costAmount: payload.costAmount,
            costCurrency: payload.costCurrency,
            ...(payload.stockQuantity !== undefined ? { stockQuantity: payload.stockQuantity } : {}),
          }),
    });
    if (!result.ok) {
      setFieldErrors(result.error.fields ?? {});
      setError(errorLine(result.error));
      return false;
    }
    toast.success("Variante actualizada");
    setEditing(null);
    reload();
    return true;
  };

  useEffect(() => {
    if (!registerSaveHandler) return;
    if (!dirty) {
      registerSaveHandler(null);
      return;
    }
    registerSaveHandler(persistEditing);
    return () => registerSaveHandler(null);
    // persistEditing cierra sobre editing/draft actuales; se re-registra al cambiar dirty.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- register on dirty toggles
  }, [dirty, registerSaveHandler, editing, draft, productId]);

  const openCreate = () => {
    setEditing("new");
    setDraft(emptyVariantDraft());
    setError(null);
    setFieldErrors({});
  };

  const toggle = (variant: VariantRowDTO) => {
    startTransition(async () => {
      const result = await updateVariantAction({ id: variant.id, isEnabled: !variant.isEnabled });
      if (!result.ok) {
        setError(errorLine(result.error));
        toast.error(errorLine(result.error));
        return;
      }
      toast.success(variant.isEnabled ? "Variante deshabilitada" : "Variante habilitada");
      reload();
    });
  };

  const confirmDelete = () => {
    if (!deleteTarget) return;
    const target = deleteTarget;
    setDeleteTarget(null);
    startTransition(async () => {
      const result = await deleteVariantAction({ id: target.id });
      if (!result.ok) {
        setError(errorLine(result.error));
        toast.error(errorLine(result.error));
        return;
      }
      toast.success("Variante eliminada");
      if (editing !== null && editing !== "new" && editing.id === target.id) {
        setEditing(null);
      }
      setRows((current) => (current ? current.filter((row) => row.id !== target.id) : current));
      reload();
    });
  };

  const reorder = (fromIndex: number | null, toIndex: number) => {
    if (!rows || fromIndex === null) return;
    if (fromIndex === toIndex || toIndex < 0 || toIndex >= rows.length) return;
    const previous = rows;
    const reordered = [...rows];
    const [moved] = reordered.splice(fromIndex, 1);
    if (!moved) return;
    reordered.splice(toIndex, 0, moved);
    setRows(reordered.map((variant, index) => ({ ...variant, position: index })));
    setError(null);
    startTransition(async () => {
      const result = await reorderVariantsAction({
        productId,
        variantIds: reordered.map((variant) => variant.id),
      });
      if (!result.ok) {
        setRows(previous);
        setError(errorLine(result.error));
        toast.error(errorLine(result.error));
        return;
      }
      toast.success("Orden de variantes actualizado");
    });
  };

  const onDragStart = (event: DragEvent<HTMLLIElement>, index: number) => {
    setDragIndex(index);
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", String(index));
  };

  const onDragOver = (event: DragEvent<HTMLLIElement>, index: number) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    if (dragOverIndex !== index) setDragOverIndex(index);
  };

  const onDrop = (event: DragEvent<HTMLLIElement>, index: number) => {
    event.preventDefault();
    reorder(dragIndex, index);
    setDragIndex(null);
    setDragOverIndex(null);
  };

  const onDragEnd = () => {
    setDragIndex(null);
    setDragOverIndex(null);
  };

  const onHandleKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (event.key === "ArrowUp") {
      event.preventDefault();
      reorder(index, index - 1);
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      reorder(index, index + 1);
    }
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    startTransition(async () => {
      await persistEditing();
    });
  };

  const setSlot = (key: SlotKey, patch: Partial<SlotDraft>) =>
    setDraft((prev) => ({ ...prev, slots: { ...prev.slots, [key]: { ...prev.slots[key], ...patch } } }));

  async function handleImport(input: ImportSubmitInput) {
    const result = await importStockAction(input);
    if (result.ok) {
      toast.success(
        `Importación: ${result.data.valid} de ${result.data.total} unidades guardadas`,
      );
      reload();
    }
    return result;
  }

  const canCreate = !isSingleAutomatic && (manualFulfillmentType !== null || (rows?.length ?? 0) === 0);

  return (
    <section aria-labelledby="admin-variants-title" className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-0.5">
          <h3 id="admin-variants-title" className="text-base font-semibold text-text">
            Variantes
          </h3>
          <p className="text-xs leading-relaxed text-muted">
            {isSingleAutomatic
              ? "Variante única «Estándar»: el modo de entrega es fijo. No se crean, eliminan ni reordenan variantes."
              : "Costo en USD, precios por mercado/audiencia, stock y estado. El tipo de entrega lo define el producto."}
          </p>
        </div>
        {canCreate ? (
          <button type="button" onClick={openCreate} className={ADMIN_CTA_CLASS} disabled={pending}>
            Nueva variante
          </button>
        ) : null}
      </div>

      {loadError ? <ConfigAlert tone="error">{loadError}</ConfigAlert> : null}
      {error ? <ConfigAlert tone="error">{error}</ConfigAlert> : null}

      {rows === null ? (
        <div role="status" className="rounded-xl bg-bg/40 p-4 text-sm text-muted">
          Cargando variantes…
        </div>
      ) : rows.length === 0 ? (
        <div className="space-y-3 rounded-xl border border-dashed border-surface bg-surface px-4 py-8 text-center">
          <p className="text-sm font-semibold text-text">
            {isSingleAutomatic ? "Sin variante única todavía." : "Sin variantes todavía."}
          </p>
          <p className="mx-auto max-w-md text-xs leading-relaxed text-muted">
            {isSingleAutomatic
              ? "Códigos y Cuentas crean su variante «Estándar» junto con el producto. Si es un producto legado sin variante, no se puede agregar desde acá."
              : "Creá la primera con “Nueva variante” para definir costo, precio y stock. Las variantes nuevas nacen deshabilitadas."}
          </p>
          {canCreate ? (
            <button type="button" onClick={openCreate} className={ADMIN_CTA_CLASS} disabled={pending}>
              Nueva variante
            </button>
          ) : null}
        </div>
      ) : (
        <ul className="space-y-2.5" data-testid="admin-variants-list">
          {rows.map((variant, index) => {
            const isDropTarget = dragOverIndex === index && dragIndex !== index;
            return (
              <li
                key={variant.id}
                data-testid={`admin-variant-row-${variant.id}`}
                draggable={!isSingleAutomatic}
                onDragStart={isSingleAutomatic ? undefined : (event) => onDragStart(event, index)}
                onDragOver={isSingleAutomatic ? undefined : (event) => onDragOver(event, index)}
                onDrop={isSingleAutomatic ? undefined : (event) => onDrop(event, index)}
                onDragEnd={isSingleAutomatic ? undefined : onDragEnd}
                className={`space-y-2.5 rounded-xl border bg-surface p-3.5 text-sm shadow-elevate-sm transition-[border-color,opacity] duration-150 ease-out motion-reduce:transition-none ${
                  isDropTarget ? "border-action" : "border-surface"
                } ${dragIndex === index ? "opacity-60" : ""}`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex min-w-0 items-start gap-2">
                    {!isSingleAutomatic ? (
                      <button
                        type="button"
                        onKeyDown={(event) => onHandleKeyDown(event, index)}
                        aria-label={`Reordenar ${variant.name}: presioná y mové, o usá flechas arriba y abajo`}
                        title="Presioná y mové para cambiar el orden"
                        className={`${ADMIN_REORDER_BTN_CLASS} shrink-0 cursor-grab active:cursor-grabbing`}
                        disabled={pending}
                      >
                        <AdminSortIcon className="h-4 w-4" />
                      </button>
                    ) : null}
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-text">{variant.name}</span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
                        <span className="rounded-full border border-surface bg-bg px-2 py-0.5">
                          {variant.fulfillmentType === "manual_chat"
                            ? "Entrega manual"
                            : variant.isProvider
                              ? "Proveedor"
                              : isSingleAutomatic
                                ? "Entrega inmediata"
                                : "Stock propio"}
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          <span
                            aria-hidden="true"
                            className={`size-1.5 rounded-full ${variant.isEnabled ? "bg-success" : "bg-muted"}`}
                          />
                          {variant.isEnabled ? "Habilitada" : "Deshabilitada"}
                        </span>
                        <span className="tabular-nums">
                          Stock: <span className="font-medium text-text">{stockLabel(variant)}</span>
                        </span>
                        {variant.reservedUnits !== undefined && variant.deliveredUnits !== undefined ? (
                          <span className="tabular-nums" data-testid="admin-variant-unit-counts">
                            Reservadas: <span className="font-medium text-text">{variant.reservedUnits}</span>
                            {" · "}
                            Entregadas: <span className="font-medium text-text">{variant.deliveredUnits}</span>
                          </span>
                        ) : null}
                      </div>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => openEdit(variant)}
                      className={ADMIN_SECONDARY_CTA_CLASS}
                      disabled={pending}
                    >
                      Editar
                    </button>
                    <button
                      type="button"
                      onClick={() => toggle(variant)}
                      className={ADMIN_SECONDARY_CTA_CLASS}
                      disabled={pending}
                    >
                      {variant.isEnabled ? "Deshabilitar" : "Habilitar"}
                    </button>
                    {!isSingleAutomatic ? (
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(variant)}
                        className={ADMIN_DANGER_CTA_CLASS}
                        disabled={pending}
                      >
                        Eliminar
                      </button>
                    ) : null}
                  </div>
                </div>
                {variant.fulfillmentType === "own_stock" ? (
                  <div className="flex flex-wrap gap-2 border-t border-surface pt-2.5">
                    <button
                      type="button"
                      className={isSingleAutomatic ? ADMIN_CTA_CLASS : ADMIN_SECONDARY_CTA_CLASS}
                      onClick={() =>
                        setImportFor({
                          variantId: variant.id,
                          label: variant.name,
                        })
                      }
                    >
                      {isSingleAutomatic ? "Cargar stock" : "Importar stock"}
                    </button>
                    <button
                      type="button"
                      className={ADMIN_SECONDARY_CTA_CLASS}
                      onClick={() =>
                        setUnitsFor({
                          variantId: variant.id,
                          label: variant.name,
                        })
                      }
                      data-testid={`admin-variant-units-${variant.id}`}
                    >
                      Ver unidades
                    </button>
                  </div>
                ) : null}
                <ul className="flex flex-wrap gap-1.5 text-xs">
                  {SLOT_KEYS.map(({ key, label }) => {
                    const value = slotLabel(variant.slots[key]);
                    return value ? (
                      <li key={key} className="rounded-full bg-bg px-2.5 py-1 text-muted">
                        {label}: <span className="font-medium tabular-nums text-text">{value}</span>
                      </li>
                    ) : null;
                  })}
                </ul>
                {isSingleAutomatic && variant.availableUnits === 0 ? (
                  <p className="text-xs text-warning">Sin unidades disponibles: figura agotado en la tienda.</p>
                ) : null}
                {isSingleAutomatic && variant.fulfillmentType === "own_stock" && !variant.isEnabled ? (
                  <p className="text-xs text-muted">Habilitá la variante para que se pueda comprar.</p>
                ) : null}
                {variant.isEnabled && !variant.slots.clientUsd ? (
                  <p className="text-xs text-warning">No se podrá cotizar hasta definir un precio de cliente.</p>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      {editing !== null ? (
        <form
          onSubmit={submit}
          className="space-y-4 rounded-xl border border-surface bg-surface p-4 shadow-elevate-sm sm:p-5"
          aria-busy={pending}
          data-testid="admin-variant-form"
        >
          <div className="space-y-0.5">
            <h4 className="text-sm font-semibold text-text">
              {editing === "new" ? "Nueva variante" : "Editar variante"}
            </h4>
            <p className="text-xs leading-relaxed text-muted">
              {editing === "new"
                ? "La variante nace deshabilitada; podés habilitarla cuando esté lista."
                : isProviderEditing
                  ? "Podés ajustar nombre, precios y estado. Costo y stock se sincronizan del proveedor."
                  : isSingleAutomatic
                    ? "Variante única automática: ajustá costo, precio y estado."
                    : "Ajustá costo (USD), precios por margen o manual, stock y estado."}
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1.5 text-xs font-medium uppercase tracking-wide text-muted">
              <span>
                Nombre <span className="text-danger" aria-hidden="true">*</span>
              </span>
              <input
                value={draft.name}
                onChange={(event) => setDraft((prev) => ({ ...prev, name: event.target.value }))}
                maxLength={120}
                required
                aria-required="true"
                disabled={pending || isSingleAutomatic}
                className={ADMIN_INPUT_CLASS}
              />
              {isSingleAutomatic ? (
                <span className="text-xs font-normal normal-case tracking-normal text-muted">
                  La variante única se llama «Estándar».
                </span>
              ) : null}
              {fieldErrors.name ? <span className="text-xs text-danger">Nombre inválido.</span> : null}
            </label>
            <label className="flex flex-col gap-1.5 text-xs font-medium uppercase tracking-wide text-muted">
              Costo (USD)
              <input
                value={draft.costAmount}
                onChange={(event) => setDraft((prev) => ({ ...prev, costAmount: event.target.value }))}
                inputMode="decimal"
                placeholder="Costo en dólares"
                disabled={pending || isProviderEditing}
                className={`${ADMIN_INPUT_CLASS} tabular-nums`}
              />
              <span className="text-xs font-normal normal-case tracking-normal text-muted">
                Costo en dólares; el margen se calcula sobre este valor.
              </span>
            </label>
            {usesStockQuantity ? (
              <label className="flex flex-col gap-1.5 text-xs font-medium uppercase tracking-wide text-muted">
                Stock disponible
                <input
                  type="number"
                  min={0}
                  step={1}
                  value={draft.stockQuantity}
                  onChange={(event) => setDraft((prev) => ({ ...prev, stockQuantity: event.target.value }))}
                  placeholder="Vacío = sin tope"
                  disabled={pending}
                  className={`${ADMIN_INPUT_CLASS} tabular-nums`}
                  data-testid="admin-variant-stock-quantity"
                />
                <span className="normal-case font-normal tracking-normal text-muted">
                  {isSingleAutomatic
                    ? "Tope anterior. Vacialo para dejarlo ilimitado; después no se puede volver a poner."
                    : "Entero ≥ 0. Vacío deja el stock sin tope."}
                </span>
                {fieldErrors.stockQuantity ? (
                  <span className="normal-case font-normal tracking-normal text-xs text-danger">
                    Stock inválido: usá un entero ≥ 0.
                  </span>
                ) : null}
              </label>
            ) : null}
            {editing === "new" ? (
              <p className="self-end text-xs leading-relaxed text-muted">
                Nace deshabilitada. Usá “Habilitar” en la lista cuando quieras publicarla.
              </p>
            ) : (
              <label className="flex min-h-11 items-center gap-2 self-end text-sm text-text">
                <input
                  type="checkbox"
                  checked={draft.isEnabled}
                  onChange={(event) => setDraft((prev) => ({ ...prev, isEnabled: event.target.checked }))}
                  disabled={pending}
                  className="size-5 accent-action"
                />
                Habilitada
              </label>
            )}
          </div>

          <fieldset className="space-y-2.5 border-t border-surface pt-4">
            <legend className="text-sm font-semibold text-text">Precios por audiencia</legend>
            {SLOT_KEYS.map(({ key, label }) => {
              const slot = draft.slots[key];
              const preview = previewSlotPrice({
                mode: slot.mode,
                amount: slot.amount,
                marginPct: slot.marginPct,
                costUsd: draft.costAmount,
                usdToBobRate,
              });
              return (
                <div key={key} className="grid grid-cols-1 items-end gap-2 sm:grid-cols-3">
                  <label className="flex flex-col gap-1 text-xs text-muted">
                    {label}
                    <select
                      value={slot.mode}
                      onChange={(event) => setSlot(key, { mode: event.target.value as SlotDraft["mode"] })}
                      disabled={pending}
                      className={ADMIN_INPUT_CLASS}
                    >
                      <option value="none">Sin definir</option>
                      <option value="manual">Manual (monto)</option>
                      <option value="derived">Por margen</option>
                    </select>
                  </label>
                  {slot.mode === "manual" ? (
                    <input
                      value={slot.amount}
                      onChange={(event) => setSlot(key, { amount: event.target.value })}
                      inputMode="decimal"
                      placeholder="monto > 0"
                      aria-label={`${label} monto`}
                      disabled={pending}
                      className={`${ADMIN_INPUT_CLASS} tabular-nums`}
                    />
                  ) : null}
                  {slot.mode === "derived" ? (
                    <input
                      value={slot.marginPct}
                      onChange={(event) => setSlot(key, { marginPct: event.target.value })}
                      inputMode="decimal"
                      placeholder="margen % 0..1000"
                      aria-label={`${label} margen`}
                      disabled={pending}
                      className={`${ADMIN_INPUT_CLASS} tabular-nums`}
                    />
                  ) : null}
                  {preview ? (
                    <p
                      role="status"
                      aria-live="polite"
                      data-testid={`admin-slot-preview-${key}`}
                      className={`text-xs leading-relaxed ${
                        preview.ok ? "font-medium tabular-nums text-text" : "text-muted"
                      }`}
                    >
                      {preview.ok ? (
                        <>
                          {formatPreviewMoney(preview.usd, "USD")}
                          {preview.bob ? ` · ≈ ${formatPreviewMoney(preview.bob, "BOB")}` : " · Falta tasa USD→BOB"}
                        </>
                      ) : preview.reason === "missing_cost" ? (
                        "Cargá el costo (USD) para ver el precio"
                      ) : preview.reason === "invalid_amount" ? (
                        "Monto inválido"
                      ) : (
                        "Margen inválido"
                      )}
                    </p>
                  ) : null}
                </div>
              );
            })}
            <p className="text-xs leading-relaxed text-muted">
              El precio se guarda en USD; la vista en Bs se calcula con la tasa vigente. Por margen no persiste el importe: el resolvedor lo calcula al leer. Un slot sin definir se omite.
            </p>
          </fieldset>

          <div className="flex flex-wrap justify-end gap-2 border-t border-surface pt-4">
            <button type="button" onClick={() => setEditing(null)} className={ADMIN_SECONDARY_CTA_CLASS} disabled={pending}>
              Cancelar
            </button>
            <button type="submit" className={ADMIN_CTA_CLASS} disabled={pending}>
              {pending ? "Guardando…" : "Guardar variante"}
            </button>
          </div>
        </form>
      ) : null}

      <AdminImportModal
        open={importFor !== null}
        onClose={() => setImportFor(null)}
        variants={importFor ? [{ variantId: importFor.variantId, label: importFor.label }] : []}
        manualFulfillmentType={manualFulfillmentType}
        onSubmit={handleImport}
      />

      <AdminStockUnitsModal
        key={unitsFor?.variantId ?? "closed"}
        open={unitsFor !== null}
        variant={unitsFor}
        onClose={() => setUnitsFor(null)}
        onVoided={reload}
      />

      <AlertModal
        open={deleteTarget !== null}
        title="Eliminar variante"
        description={`Se elimina “${deleteTarget?.name ?? ""}” (soft-delete). No se borra en duro ni afecta a otras variantes.`}
        confirmLabel="Eliminar"
        onCancel={() => setDeleteTarget(null)}
        onConfirm={confirmDelete}
      />
    </section>
  );
}
