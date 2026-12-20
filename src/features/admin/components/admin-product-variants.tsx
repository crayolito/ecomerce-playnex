"use client";

import { useEffect, useId, useMemo, useState, useTransition, type FormEvent } from "react";
import { toast } from "@/components/toast";
import { defaultTitleForCode } from "@/lib/errors/codes";
import { importStockAction } from "../actions/import-stock";
import { createVariantAction, listVariantsAction, updateVariantAction } from "../actions/variant-actions";
import type { ProductRowDTO, VariantRowDTO } from "../data/catalog-admin-ops";
import {
  SLOT_KEYS,
  buildVariantPayload,
  emptyVariantDraft,
  inputFieldTypeLabel,
  variantDraftFromRow,
  type SlotDraft,
  type VariantDraft,
} from "../lib/admin-product-draft";
import { ADMIN_CTA_CLASS, ADMIN_INPUT_CLASS, ADMIN_SECONDARY_CTA_CLASS } from "../lib/admin-ui";
import { ConfigAlert } from "./admin-config-cards";
import { AdminImportModal, type ImportSubmitInput } from "./admin-import-modal";
import { AdminStockUnitsModal } from "./admin-stock-units-modal";
import { AdminVariantInputFields } from "./admin-variant-input-fields";

function errorLine(error: { code: string; correlationId: string }): string {
  return `${error.code}: ${defaultTitleForCode(error.code)} · ref. ${error.correlationId}`;
}

function slotLabel(slot: VariantRowDTO["slots"][keyof VariantRowDTO["slots"]]): string | null {
  if (!slot) return null;
  return slot.mode === "manual" ? `${slot.amount}` : `+${slot.marginPct}%`;
}

function draftsEqual(a: VariantDraft, b: VariantDraft): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function stockLabel(variant: VariantRowDTO, manualFulfillmentType: ProductRowDTO["manualFulfillmentType"]): string {
  if (variant.fulfillmentType === "own_stock") {
    return variant.availableUnits === null ? "—" : String(variant.availableUnits);
  }
  if (variant.fulfillmentType === "manual_chat") {
    if (manualFulfillmentType === "manual_topup") return "Ilimitado";
    return variant.stockQuantity === null ? "Sin tope" : String(variant.stockQuantity);
  }
  if (variant.isProvider) {
    return variant.providerStock === null ? "—" : String(variant.providerStock);
  }
  return "—";
}

/**
 * AC-PROD-07..09 — variantes del producto: listado real, alta con 4 slots,
 * campos requeridos del comprador (`input_schema` v1) y edición sin cambiar
 * `fulfillmentType`. Las variantes de proveedor permiten editar datos de catálogo,
 * pero conservan costo, moneda y stock como datos derivados del espejo.
 * Stock: numérico en manual_chat; unidades/import en own_stock.
 */
export function AdminProductVariants({
  productId,
  manualFulfillmentType,
  onDirtyChange,
  registerSaveHandler,
}: {
  productId: string;
  manualFulfillmentType: ProductRowDTO["manualFulfillmentType"];
  onDirtyChange?: (dirty: boolean) => void;
  registerSaveHandler?: (handler: (() => Promise<boolean>) | null) => void;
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
  const inputFieldsId = useId();

  const baseline = useMemo(() => {
    if (editing === null) return null;
    if (editing === "new") return emptyVariantDraft();
    return variantDraftFromRow(editing);
  }, [editing]);

  const dirty = editing !== null && baseline !== null && !draftsEqual(draft, baseline);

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
    })();
    return () => {
      active = false;
    };
  }, [productId, reloadKey]);

  const reload = () => setReloadKey((value) => value + 1);

  const persistEditing = async (): Promise<boolean> => {
    if (editing === null) return true;
    setError(null);
    setFieldErrors({});
    const built = buildVariantPayload(draft);
    if (!built.ok) {
      setError(built.message);
      return false;
    }

    if (editing === "new") {
      const result = await createVariantAction({ productId, ...built.payload });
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
      name: built.payload.name,
      isEnabled: built.payload.isEnabled,
      position: built.payload.position,
      ...(built.payload.slots ? { slots: built.payload.slots } : {}),
      ...(editing.isProvider
        ? editing.provider === "vemper"
          ? { inputSchema: built.payload.inputSchema }
          : {}
        : {
            costAmount: built.payload.costAmount,
            costCurrency: built.payload.costCurrency,
            ...(built.payload.stockQuantity !== undefined
              ? { stockQuantity: built.payload.stockQuantity }
              : {}),
            inputSchema: built.payload.inputSchema,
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

  const openEdit = (variant: VariantRowDTO) => {
    setEditing(variant);
    setDraft(variantDraftFromRow(variant));
    setError(null);
    setFieldErrors({});
  };

  const toggle = (variant: VariantRowDTO) => {
    startTransition(async () => {
      const result = await updateVariantAction({ id: variant.id, isEnabled: !variant.isEnabled });
      if (!result.ok) {
        setError(errorLine(result.error));
        return;
      }
      toast.success(variant.isEnabled ? "Variante deshabilitada" : "Variante habilitada");
      reload();
    });
  };

  const moveVariant = (index: number, delta: number) => {
    if (!rows) return;
    const target = index + delta;
    if (target < 0 || target >= rows.length) return;
    const reordered = [...rows];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(target, 0, moved);
    setError(null);
    startTransition(async () => {
      for (let position = 0; position < reordered.length; position += 1) {
        const variant = reordered[position];
        if (variant.position === position) continue;
        const result = await updateVariantAction({ id: variant.id, position });
        if (!result.ok) {
          setError(errorLine(result.error));
          reload();
          return;
        }
      }
      toast.success("Orden de variantes actualizado");
      reload();
    });
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    startTransition(async () => {
      await persistEditing();
    });
  };

  const setSlot = (key: (typeof SLOT_KEYS)[number]["key"], patch: Partial<SlotDraft>) =>
    setDraft((prev) => ({ ...prev, slots: { ...prev.slots, [key]: { ...prev.slots[key], ...patch } } }));

  const isProviderEditing = editing !== null && editing !== "new" && editing.isProvider;
  const canEditInputSchema =
    editing === "new" ||
    (editing !== null && (!editing.isProvider || editing.provider === "vemper"));
  const readOnlyProviderSchema =
    editing !== null && editing !== "new" && !canEditInputSchema ? editing : null;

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

  return (
    <section aria-labelledby="admin-variants-title" className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-0.5">
          <h3 id="admin-variants-title" className="text-base font-semibold text-text">
            Variantes
          </h3>
          <p className="text-xs leading-relaxed text-muted">
            Entrega, costos, precios por moneda y audiencia, y datos que se piden al comprador.
          </p>
        </div>
        {manualFulfillmentType === null ? (
          <button type="button" onClick={openCreate} className={ADMIN_SECONDARY_CTA_CLASS} disabled={pending}>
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
        <div className="rounded-xl border border-dashed border-surface bg-bg/40 px-4 py-6 text-center">
          <p className="text-sm font-medium text-text">Sin variantes todavía.</p>
          <p className="mt-1 text-xs leading-relaxed text-muted">
            Creá la primera con “Nueva variante” para definir precio y entrega.
          </p>
        </div>
      ) : (
        <ul className="space-y-2.5">
          {rows.map((variant, index) => (
            <li key={variant.id} className="space-y-2.5 rounded-xl border border-surface bg-bg/40 p-3.5 text-sm">
              <div className="flex flex-wrap items-start justify-between gap-3">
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
                      Stock: <span className="font-medium text-text">{stockLabel(variant, manualFulfillmentType)}</span>
                    </span>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => moveVariant(index, -1)}
                    className={ADMIN_SECONDARY_CTA_CLASS}
                    disabled={pending || index === 0}
                    aria-label={`Subir ${variant.name}`}
                  >
                    Subir
                  </button>
                  <button
                    type="button"
                    onClick={() => moveVariant(index, 1)}
                    className={ADMIN_SECONDARY_CTA_CLASS}
                    disabled={pending || index === rows.length - 1}
                    aria-label={`Bajar ${variant.name}`}
                  >
                    Bajar
                  </button>
                  <button type="button" onClick={() => openEdit(variant)} className={ADMIN_SECONDARY_CTA_CLASS} disabled={pending}>
                    Editar
                  </button>
                  <button type="button" onClick={() => toggle(variant)} className={ADMIN_SECONDARY_CTA_CLASS} disabled={pending}>
                    {variant.isEnabled ? "Deshabilitar" : "Habilitar"}
                  </button>
                </div>
              </div>
              {variant.fulfillmentType === "own_stock" ? (
                <div className="flex flex-wrap gap-2 border-t border-surface pt-2.5">
                  <button
                    type="button"
                    className={ADMIN_SECONDARY_CTA_CLASS}
                    onClick={() =>
                      setImportFor({
                        variantId: variant.id,
                        label: variant.name,
                      })
                    }
                  >
                    {manualFulfillmentType === "account_pool" ? "Importar cuentas" : "Importar códigos"}
                  </button>
                  {manualFulfillmentType === "account_pool" ? (
                    <p className="basis-full text-xs leading-relaxed text-muted">
                      Una cuenta por fila: Correo,Contraseña.
                    </p>
                  ) : manualFulfillmentType === "code_pool" ? (
                    <p className="basis-full text-xs leading-relaxed text-muted">
                      Un código o licencia por fila.
                    </p>
                  ) : null}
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
              {variant.inputSchema.length > 0 ? (
                <p className="text-xs leading-relaxed text-muted">
                  Datos del comprador:{" "}
                  <span className="text-text">
                    {variant.inputSchema
                      .map(
                        (field) =>
                          `${field.label} (${inputFieldTypeLabel(field.type)}, ${
                            field.required ? "obligatorio" : "opcional"
                          })`,
                      )
                      .join(" · ")}
                  </span>
                </p>
              ) : null}
              {variant.isEnabled && !variant.slots.clientBob && !variant.slots.clientUsd ? (
                <p className="text-xs text-warning">No se podrá cotizar hasta definir un precio de cliente.</p>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      {editing !== null ? (
        <form onSubmit={submit} className="space-y-4 rounded-xl bg-bg/40 p-4" aria-busy={pending}>
          <div className="space-y-0.5">
            <h4 className="text-sm font-semibold text-text">
              {editing === "new" ? "Nueva variante" : "Editar variante"}
            </h4>
            <p className="text-xs leading-relaxed text-muted">
              {editing === "new"
                ? "La variante nace deshabilitada salvo que marques Habilitada."
                : isProviderEditing
                  ? "Podés ajustar nombre, orden, precios y estado. Los campos del comprador se conservan al enlazar el proveedor; costo, moneda y stock se sincronizan del proveedor."
                  : "Podés ajustar precios, estado y datos que se piden al comprador."}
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
                disabled={pending}
                className={ADMIN_INPUT_CLASS}
              />
              {fieldErrors.name ? <span className="text-xs text-danger">Nombre inválido.</span> : null}
            </label>
            {isProviderEditing ? (
              <div className="flex flex-col gap-1.5 text-xs font-medium uppercase tracking-wide text-muted">
                <span>Entrega</span>
                <span className="text-sm font-normal normal-case text-text">Proveedor</span>
              </div>
            ) : (
              <label className="flex flex-col gap-1.5 text-xs font-medium uppercase tracking-wide text-muted">
                Entrega
                <select
                  value={draft.fulfillmentType}
                  onChange={(event) =>
                    setDraft((prev) => ({
                      ...prev,
                      fulfillmentType: event.target.value as VariantDraft["fulfillmentType"],
                      stockQuantity: event.target.value === "manual_chat" ? prev.stockQuantity : "",
                    }))
                  }
                  disabled={editing !== "new" || pending}
                  className={ADMIN_INPUT_CLASS}
                >
                  <option value="own_stock">Stock propio</option>
                  <option value="manual_chat">Entrega manual</option>
                </select>
              </label>
            )}
            <label className="flex flex-col gap-1.5 text-xs font-medium uppercase tracking-wide text-muted">
              Costo
              <input
                value={draft.costAmount}
                onChange={(event) => setDraft((prev) => ({ ...prev, costAmount: event.target.value }))}
                inputMode="decimal"
                placeholder="0.0000"
                disabled={pending || isProviderEditing}
                className={`${ADMIN_INPUT_CLASS} tabular-nums`}
              />
            </label>
            <label className="flex flex-col gap-1.5 text-xs font-medium uppercase tracking-wide text-muted">
              Moneda del costo
              <select
                value={draft.costCurrency}
                onChange={(event) => setDraft((prev) => ({ ...prev, costCurrency: event.target.value as VariantDraft["costCurrency"] }))}
                disabled={pending || isProviderEditing}
                className={ADMIN_INPUT_CLASS}
              >
                <option value="">Sin costo</option>
                <option value="BOB">BOB</option>
                <option value="USD">USD</option>
              </select>
            </label>
            {draft.fulfillmentType === "manual_chat" && manualFulfillmentType === "manual_topup" ? (
              <div className="flex flex-col gap-1.5 text-xs font-medium uppercase tracking-wide text-muted">
                Stock disponible
                <span className="text-sm font-normal normal-case tracking-normal text-text">
                  Sin límite; las recargas no consumen unidades de un pool.
                </span>
              </div>
            ) : draft.fulfillmentType === "manual_chat" ? (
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
                  Entero ≥ 0. Vacío deja el stock sin tope.
                </span>
              </label>
            ) : null}
            <label className="flex flex-col gap-1.5 text-xs font-medium uppercase tracking-wide text-muted">
              Posición
              <input
                type="number"
                min={0}
                step={1}
                value={draft.position}
                onChange={(event) => setDraft((prev) => ({ ...prev, position: event.target.value }))}
                disabled={pending}
                className={`${ADMIN_INPUT_CLASS} tabular-nums`}
              />
            </label>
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
          </div>

          <fieldset className="space-y-2.5 border-t border-surface pt-4">
            <legend className="text-sm font-semibold text-text">Precios por audiencia</legend>
            {SLOT_KEYS.map(({ key, label }) => (
              <div key={key} className="grid grid-cols-1 items-end gap-2 sm:grid-cols-3">
                <label className="flex flex-col gap-1 text-xs text-muted">
                  {label}
                  <select
                    value={draft.slots[key].mode}
                    onChange={(event) => setSlot(key, { mode: event.target.value as SlotDraft["mode"] })}
                    disabled={pending}
                    className={ADMIN_INPUT_CLASS}
                  >
                    <option value="none">Sin definir</option>
                    <option value="manual">Manual (monto)</option>
                    <option value="derived">Derivado (margen)</option>
                  </select>
                </label>
                {draft.slots[key].mode === "manual" ? (
                  <input
                    value={draft.slots[key].amount}
                    onChange={(event) => setSlot(key, { amount: event.target.value })}
                    inputMode="decimal"
                    placeholder="monto > 0"
                    aria-label={`${label} monto`}
                    disabled={pending}
                    className={`${ADMIN_INPUT_CLASS} tabular-nums`}
                  />
                ) : null}
                {draft.slots[key].mode === "derived" ? (
                  <input
                    value={draft.slots[key].marginPct}
                    onChange={(event) => setSlot(key, { marginPct: event.target.value })}
                    inputMode="decimal"
                    placeholder="margen % 0..1000"
                    aria-label={`${label} margen`}
                    disabled={pending}
                    className={`${ADMIN_INPUT_CLASS} tabular-nums`}
                  />
                ) : null}
              </div>
            ))}
            <p className="text-xs leading-relaxed text-muted">
              Derivado no persiste el importe: el resolver lo calcula al leer. Un slot sin definir se omite.
            </p>
          </fieldset>

          {canEditInputSchema ? (
            <AdminVariantInputFields
              fields={draft.inputSchema}
              onChange={(inputSchema) => setDraft((prev) => ({ ...prev, inputSchema }))}
              idPrefix={inputFieldsId}
              allowNumber={manualFulfillmentType === "manual_topup"}
              disabled={pending}
            />
          ) : readOnlyProviderSchema ? (
            <section className="space-y-2 border-t border-surface pt-4">
              <h5 className="text-sm font-semibold text-text">Campos que completa el comprador</h5>
              <p className="text-xs leading-relaxed text-muted">
                El proveedor define estos datos; no se editan desde el catálogo y se conservan al mantener el vínculo.
              </p>
              {readOnlyProviderSchema.inputSchema.length === 0 ? (
                <p className="text-xs text-muted">Sin campos definidos.</p>
              ) : (
                <ul className="space-y-1 text-xs text-text">
                  {readOnlyProviderSchema.inputSchema.map((field) => (
                    <li key={field.key}>
                      <span className="font-medium">{field.label}</span> · {inputFieldTypeLabel(field.type)} ·{" "}
                      {field.required ? "Obligatorio" : "Opcional"}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ) : null}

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
        onSubmit={handleImport}
      />

      <AdminStockUnitsModal
        key={unitsFor?.variantId ?? "closed"}
        open={unitsFor !== null}
        variant={unitsFor}
        onClose={() => setUnitsFor(null)}
        onVoided={reload}
      />
    </section>
  );
}
