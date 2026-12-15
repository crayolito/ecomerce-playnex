"use client";

import Link from "next/link";
import { useEffect, useState, useTransition, type FormEvent } from "react";
import { toast } from "@/components/toast";
import { defaultTitleForCode } from "@/lib/errors/codes";
import { createVariantAction, listVariantsAction, updateVariantAction } from "../actions/variant-actions";
import type { SlotDTO, VariantRowDTO } from "../data/catalog-admin-ops";
import { ADMIN_CTA_CLASS, ADMIN_INPUT_CLASS, ADMIN_SECONDARY_CTA_CLASS } from "../lib/admin-ui";
import { ConfigAlert } from "./admin-config-cards";

type SlotKey = keyof VariantRowDTO["slots"];
const SLOT_KEYS: { key: SlotKey; label: string }[] = [
  { key: "clientBob", label: "Cliente BOB" },
  { key: "clientUsd", label: "Cliente USD" },
  { key: "resellerBob", label: "Revendedor BOB" },
  { key: "resellerUsd", label: "Revendedor USD" },
];

type SlotDraft = { mode: "none" | "manual" | "derived"; amount: string; marginPct: string };
type VariantDraft = {
  name: string;
  fulfillmentType: "own_stock" | "manual_chat";
  isEnabled: boolean;
  position: string;
  costAmount: string;
  costCurrency: "" | "BOB" | "USD";
  slots: Record<SlotKey, SlotDraft>;
};

const EMPTY_SLOT: SlotDraft = { mode: "none", amount: "", marginPct: "" };
const EMPTY_DRAFT: VariantDraft = {
  name: "",
  fulfillmentType: "own_stock",
  isEnabled: false,
  position: "0",
  costAmount: "",
  costCurrency: "",
  slots: {
    clientBob: { ...EMPTY_SLOT },
    clientUsd: { ...EMPTY_SLOT },
    resellerBob: { ...EMPTY_SLOT },
    resellerUsd: { ...EMPTY_SLOT },
  },
};

function errorLine(error: { code: string; correlationId: string }): string {
  return `${error.code}: ${defaultTitleForCode(error.code)} · ref. ${error.correlationId}`;
}

function slotDraftOf(slot: SlotDTO | null): SlotDraft {
  if (!slot) return { ...EMPTY_SLOT };
  return slot.mode === "manual"
    ? { mode: "manual", amount: slot.amount, marginPct: "" }
    : { mode: "derived", amount: "", marginPct: slot.marginPct };
}

function draftOf(variant: VariantRowDTO): VariantDraft {
  return {
    name: variant.name,
    fulfillmentType: variant.fulfillmentType === "manual_chat" ? "manual_chat" : "own_stock",
    isEnabled: variant.isEnabled,
    position: String(variant.position),
    costAmount: variant.costAmount ?? "",
    costCurrency: variant.costCurrency ?? "",
    slots: {
      clientBob: slotDraftOf(variant.slots.clientBob),
      clientUsd: slotDraftOf(variant.slots.clientUsd),
      resellerBob: slotDraftOf(variant.slots.resellerBob),
      resellerUsd: slotDraftOf(variant.slots.resellerUsd),
    },
  };
}

function slotLabel(slot: SlotDTO | null): string | null {
  if (!slot) return null;
  return slot.mode === "manual" ? `${slot.amount}` : `+${slot.marginPct}%`;
}

/**
 * AC-PROD-07..09 — variantes del producto: listado real, alta con 4 slots y
 * edición sin cambiar `fulfillmentType`. La variante de proveedor es solo lectura
 * con link a Proveedores; nunca se envía `provider*`/`commission*`/`priceMode`.
 */
export function AdminProductVariants({ productId }: { productId: string }) {
  const [rows, setRows] = useState<VariantRowDTO[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [editing, setEditing] = useState<VariantRowDTO | "new" | null>(null);
  const [draft, setDraft] = useState<VariantDraft>(EMPTY_DRAFT);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const [reloadKey, setReloadKey] = useState(0);
  const [pending, startTransition] = useTransition();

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

  const openCreate = () => {
    setEditing("new");
    setDraft(EMPTY_DRAFT);
    setError(null);
    setFieldErrors({});
  };

  const openEdit = (variant: VariantRowDTO) => {
    setEditing(variant);
    setDraft(draftOf(variant));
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

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setFieldErrors({});
    const slots: Record<string, unknown> = {};
    for (const { key } of SLOT_KEYS) {
      const slot = draft.slots[key];
      if (slot.mode === "manual") slots[key] = { mode: "manual", amount: slot.amount.trim() };
      if (slot.mode === "derived") slots[key] = { mode: "derived", marginPct: slot.marginPct.trim() };
    }
    const costAmount = draft.costAmount.trim();
    const costCurrency = draft.costCurrency;
    if ((costAmount === "") !== (costCurrency === "")) {
      setError("Costo y moneda van juntos o ambos vacíos.");
      return;
    }

    if (editing === "new") {
      startTransition(async () => {
        const result = await createVariantAction({
          productId,
          name: draft.name.trim(),
          fulfillmentType: draft.fulfillmentType,
          isEnabled: draft.isEnabled,
          position: Number(draft.position),
          ...(Object.keys(slots).length > 0 ? { slots } : {}),
          costAmount: costAmount === "" ? null : costAmount,
          costCurrency: costCurrency === "" ? null : costCurrency,
        });
        if (!result.ok) {
          setFieldErrors(result.error.fields ?? {});
          setError(errorLine(result.error));
          return;
        }
        toast.success("Variante creada");
        setEditing(null);
        reload();
      });
      return;
    }

    if (editing === null) return;
    startTransition(async () => {
      const result = await updateVariantAction({
        id: editing.id,
        name: draft.name.trim(),
        isEnabled: draft.isEnabled,
        position: Number(draft.position),
        ...(Object.keys(slots).length > 0 ? { slots } : {}),
        costAmount: costAmount === "" ? null : costAmount,
        costCurrency: costCurrency === "" ? null : costCurrency,
      });
      if (!result.ok) {
        setFieldErrors(result.error.fields ?? {});
        setError(errorLine(result.error));
        return;
      }
      toast.success("Variante actualizada");
      setEditing(null);
      reload();
    });
  };

  const setSlot = (key: SlotKey, patch: Partial<SlotDraft>) =>
    setDraft((prev) => ({ ...prev, slots: { ...prev.slots, [key]: { ...prev.slots[key], ...patch } } }));

  return (
    <section aria-labelledby="admin-variants-title" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id="admin-variants-title" className="text-sm font-semibold text-text">Variantes</h3>
        <button type="button" onClick={openCreate} className={ADMIN_SECONDARY_CTA_CLASS} disabled={pending}>
          Nueva variante
        </button>
      </div>

      {loadError ? <ConfigAlert tone="error">{loadError}</ConfigAlert> : null}
      {error ? <ConfigAlert tone="error">{error}</ConfigAlert> : null}

      {rows === null ? (
        <p className="text-sm text-muted">Cargando variantes…</p>
      ) : rows.length === 0 ? (
        <p className="text-sm text-muted">Sin variantes todavía.</p>
      ) : (
        <ul className="space-y-2">
          {rows.map((variant) => (
            <li key={variant.id} className="rounded-lg border border-surface bg-bg px-3 py-2.5 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <span className="font-medium text-text">{variant.name}</span>{" "}
                  <span className="text-xs text-muted">
                    {variant.fulfillmentType === "manual_chat" ? "Entrega manual" : "Stock propio"}
                  </span>
                  {variant.isProvider ? (
                    <span className="ml-2 inline-flex rounded-full border border-action bg-bg px-2 py-0.5 text-xs font-medium text-action-text">Proveedor</span>
                  ) : null}
                  <span className="ml-2 text-xs text-muted">{variant.isEnabled ? "Habilitada" : "Deshabilitada"}</span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {variant.isProvider ? (
                    <Link href="/admin/proveedores" className={ADMIN_SECONDARY_CTA_CLASS}>Ver en Proveedores</Link>
                  ) : (
                    <>
                      <button type="button" onClick={() => openEdit(variant)} className={ADMIN_SECONDARY_CTA_CLASS} disabled={pending}>
                        Editar
                      </button>
                      <button type="button" onClick={() => toggle(variant)} className={ADMIN_SECONDARY_CTA_CLASS} disabled={pending}>
                        {variant.isEnabled ? "Deshabilitar" : "Habilitar"}
                      </button>
                    </>
                  )}
                </div>
              </div>
              <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
                {SLOT_KEYS.map(({ key, label }) => {
                  const value = slotLabel(variant.slots[key]);
                  return value ? <li key={key}>{label}: <span className="tabular-nums text-text">{value}</span></li> : null;
                })}
                {variant.isEnabled && !variant.slots.clientBob && !variant.slots.clientUsd ? (
                  <li className="text-warning">No se podrá cotizar hasta definir un precio de cliente.</li>
                ) : null}
              </ul>
            </li>
          ))}
        </ul>
      )}

      {editing !== null ? (
        <form onSubmit={submit} className="space-y-3 rounded-lg border border-surface bg-bg p-3" aria-busy={pending}>
          <h4 className="text-sm font-semibold text-text">{editing === "new" ? "Nueva variante" : "Editar variante"}</h4>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1.5 text-xs font-medium uppercase tracking-wide text-muted">
              Nombre
              <input
                value={draft.name}
                onChange={(event) => setDraft((prev) => ({ ...prev, name: event.target.value }))}
                maxLength={120}
                required
                className={ADMIN_INPUT_CLASS}
              />
              {fieldErrors.name ? <span className="text-xs text-danger">Nombre inválido.</span> : null}
            </label>
            <label className="flex flex-col gap-1.5 text-xs font-medium uppercase tracking-wide text-muted">
              Entrega
              <select
                value={draft.fulfillmentType}
                onChange={(event) => setDraft((prev) => ({ ...prev, fulfillmentType: event.target.value as VariantDraft["fulfillmentType"] }))}
                disabled={editing !== "new"}
                className={ADMIN_INPUT_CLASS}
              >
                <option value="own_stock">Stock propio</option>
                <option value="manual_chat">Entrega manual</option>
              </select>
            </label>
            <label className="flex flex-col gap-1.5 text-xs font-medium uppercase tracking-wide text-muted">
              Costo
              <input
                value={draft.costAmount}
                onChange={(event) => setDraft((prev) => ({ ...prev, costAmount: event.target.value }))}
                inputMode="decimal"
                placeholder="0.0000"
                className={`${ADMIN_INPUT_CLASS} tabular-nums`}
              />
            </label>
            <label className="flex flex-col gap-1.5 text-xs font-medium uppercase tracking-wide text-muted">
              Moneda del costo
              <select
                value={draft.costCurrency}
                onChange={(event) => setDraft((prev) => ({ ...prev, costCurrency: event.target.value as VariantDraft["costCurrency"] }))}
                className={ADMIN_INPUT_CLASS}
              >
                <option value="">Sin costo</option>
                <option value="BOB">BOB</option>
                <option value="USD">USD</option>
              </select>
            </label>
            <label className="flex flex-col gap-1.5 text-xs font-medium uppercase tracking-wide text-muted">
              Posición
              <input
                type="number"
                min={0}
                step={1}
                value={draft.position}
                onChange={(event) => setDraft((prev) => ({ ...prev, position: event.target.value }))}
                className={`${ADMIN_INPUT_CLASS} tabular-nums`}
              />
            </label>
            <label className="flex min-h-11 items-center gap-2 self-end text-sm text-text">
              <input
                type="checkbox"
                checked={draft.isEnabled}
                onChange={(event) => setDraft((prev) => ({ ...prev, isEnabled: event.target.checked }))}
                className="size-5 accent-action"
              />
              Habilitada
            </label>
          </div>

          <fieldset className="space-y-2">
            <legend className="text-xs font-medium uppercase tracking-wide text-muted">Precios por audiencia</legend>
            {SLOT_KEYS.map(({ key, label }) => (
              <div key={key} className="grid grid-cols-1 items-end gap-2 sm:grid-cols-3">
                <label className="flex flex-col gap-1 text-xs text-muted">
                  {label}
                  <select
                    value={draft.slots[key].mode}
                    onChange={(event) => setSlot(key, { mode: event.target.value as SlotDraft["mode"] })}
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
                    className={`${ADMIN_INPUT_CLASS} tabular-nums`}
                  />
                ) : null}
              </div>
            ))}
            <p className="text-xs text-muted">
              Derivado no persiste el importe: el resolver lo calcula al leer. Un slot sin definir se omite.
            </p>
          </fieldset>

          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" onClick={() => setEditing(null)} className={ADMIN_SECONDARY_CTA_CLASS} disabled={pending}>
              Cancelar
            </button>
            <button type="submit" className={ADMIN_CTA_CLASS} disabled={pending}>
              {pending ? "Guardando…" : "Guardar variante"}
            </button>
          </div>
        </form>
      ) : null}
    </section>
  );
}
