"use client";

import { useEffect, useId, useRef, useState } from "react";
import { ConfigAlert } from "./admin-config-cards";
import { AdminCloseIcon } from "./admin-nav-icons";
import type { ProductRowDTO } from "../data/catalog-admin-ops";
import {
  ACCOUNT_POOL_PARTIAL_ROW_MESSAGE,
  accountPoolHasPartialRow,
  accountPoolReadyCount,
  countCodePoolLines,
  emptyAccountPoolRow,
  serializeAccountPoolRows,
  type AccountPoolRow,
  type SingleCredentialDraft,
} from "../lib/admin-product-draft";
import {
  ADMIN_CTA_CLASS,
  ADMIN_ICON_BTN_CLASS,
  ADMIN_INPUT_CLASS,
  ADMIN_SECONDARY_CTA_CLASS,
} from "../lib/admin-ui";

export type ImportVariantOption = {
  variantId: string;
  label: string;
  manualFulfillmentType?: ProductRowDTO["manualFulfillmentType"];
};

export type ImportSubmitInput = { variantId: string; text: string };

type ImportRejection = { row: number; reason: string; detail?: string };

type ImportOutcome =
  | { ok: true; data: { total: number; valid: number; rejected: number; errors: ImportRejection[] } }
  | { ok: false; error: { code: string; correlationId: string } };

type AdminImportModalProps = {
  open: boolean;
  onClose: () => void;
  variants: ImportVariantOption[];
  manualFulfillmentType?: ProductRowDTO["manualFulfillmentType"];
  onSubmit: (input: ImportSubmitInput) => Promise<ImportOutcome>;
};

const MAX_LISTED_REJECTIONS = 50;

function countUnits(value: string): number {
  const tokens = value
    .split(/[,\t;\r\n]+/)
    .map((token) => token.trim())
    .filter(Boolean);
  if (tokens.length > 1 && /^(c[oó]digo(s)?|code(s)?)$/i.test(tokens[0])) return tokens.length - 1;
  return tokens.length;
}

/** Una fila = una cuenta = una unidad de stock. También la usa el alta de producto inmediato. */
export function AdminAccountRowsField({
  rows,
  onChange,
  disabled,
}: {
  rows: AccountPoolRow[];
  onChange: (next: AccountPoolRow[]) => void;
  disabled: boolean;
}) {
  const ready = accountPoolReadyCount(rows);

  function updateAccountRow(index: number, patch: Partial<AccountPoolRow>) {
    onChange(rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  }

  function addAccountRow() {
    onChange([...rows, emptyAccountPoolRow()]);
  }

  function duplicateAccountRow(index: number) {
    const source = rows[index];
    if (!source) return;
    onChange([...rows.slice(0, index + 1), { ...source }, ...rows.slice(index + 1)]);
  }

  function removeAccountRow(index: number) {
    onChange(rows.filter((_, i) => i !== index));
  }

  return (
    <section className="space-y-2.5" aria-label="Unidades de cuentas">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-medium uppercase tracking-wide text-muted">Cuentas</span>
        <span className="text-xs tabular-nums text-muted" role="status" aria-live="polite">
          {ready} cuenta{ready === 1 ? "" : "s"} lista{ready === 1 ? "" : "s"}
        </span>
      </div>
      {rows.length === 0 ? (
        <p className="text-xs leading-relaxed text-muted">
          Todavía no hay cuentas. Agregá al menos una.
        </p>
      ) : (
        <ul className="space-y-2.5">
          {rows.map((row, index) => (
            <li key={index} className="space-y-3 rounded-lg border border-surface bg-bg p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-medium uppercase tracking-wide text-muted">
                  Cuenta {index + 1}
                </span>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => duplicateAccountRow(index)}
                    disabled={disabled}
                    className={ADMIN_SECONDARY_CTA_CLASS}
                  >
                    Duplicar fila
                  </button>
                  <button
                    type="button"
                    onClick={() => removeAccountRow(index)}
                    disabled={disabled}
                    aria-label={`Quitar cuenta ${index + 1}`}
                    className={ADMIN_SECONDARY_CTA_CLASS}
                  >
                    Quitar
                  </button>
                </div>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="flex flex-col gap-1.5 text-xs font-medium uppercase tracking-wide text-muted">
                  Correo
                  <input
                    value={row.correo}
                    onChange={(event) => updateAccountRow(index, { correo: event.target.value })}
                    autoComplete="off"
                    disabled={disabled}
                    className={ADMIN_INPUT_CLASS}
                  />
                </label>
                <label className="flex flex-col gap-1.5 text-xs font-medium uppercase tracking-wide text-muted">
                  Contraseña
                  <input
                    value={row.contrasena}
                    onChange={(event) => updateAccountRow(index, { contrasena: event.target.value })}
                    autoComplete="off"
                    disabled={disabled}
                    className={ADMIN_INPUT_CLASS}
                  />
                </label>
              </div>
            </li>
          ))}
        </ul>
      )}
      {accountPoolHasPartialRow(rows) ? (
        <p role="alert" className="text-sm text-danger">
          {ACCOUNT_POOL_PARTIAL_ROW_MESSAGE}
        </p>
      ) : null}
      <button
        type="button"
        onClick={addAccountRow}
        disabled={disabled}
        className={ADMIN_SECONDARY_CTA_CLASS}
      >
        Agregar cuenta
      </button>
    </section>
  );
}

/** Exactly one credential for an immediate unit variant (`account_pool` or `code_pool`). */
export function AdminSingleCredentialField({
  manualType,
  value,
  onChange,
  disabled,
}: {
  manualType: ProductRowDTO["manualFulfillmentType"];
  value: SingleCredentialDraft;
  onChange: (next: SingleCredentialDraft) => void;
  disabled: boolean;
}) {
  if (manualType === "account_pool") {
    return (
      <section className="space-y-2.5" aria-label="Credencial de la cuenta" data-testid="admin-single-credential">
        <span className="text-xs font-medium uppercase tracking-wide text-muted">
          Credencial <span className="text-danger" aria-hidden="true">*</span>
        </span>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1.5 text-xs font-medium uppercase tracking-wide text-muted">
            Correo
            <input
              value={value.email}
              onChange={(event) => onChange({ ...value, email: event.target.value })}
              autoComplete="off"
              spellCheck={false}
              disabled={disabled}
              required
              aria-required="true"
              className={ADMIN_INPUT_CLASS}
              data-testid="admin-credential-email"
            />
          </label>
          <label className="flex flex-col gap-1.5 text-xs font-medium uppercase tracking-wide text-muted">
            Contraseña
            <input
              value={value.password}
              onChange={(event) => onChange({ ...value, password: event.target.value })}
              autoComplete="off"
              spellCheck={false}
              disabled={disabled}
              required
              aria-required="true"
              className={ADMIN_INPUT_CLASS}
              data-testid="admin-credential-password"
            />
          </label>
        </div>
        <p className="text-xs leading-relaxed text-muted">
          Una sola cuenta por variante. Se cifra y no se muestra después de guardar.
        </p>
      </section>
    );
  }
  return (
    <label className="block space-y-1.5" data-testid="admin-single-credential">
      <span className="text-xs font-medium uppercase tracking-wide text-muted">
        Código <span className="text-danger" aria-hidden="true">*</span>
      </span>
      <input
        value={value.code}
        onChange={(event) => onChange({ ...value, code: event.target.value })}
        autoComplete="off"
        spellCheck={false}
        disabled={disabled}
        required
        aria-required="true"
        placeholder="Un solo código"
        className={`${ADMIN_INPUT_CLASS} font-mono text-xs`}
        data-testid="admin-credential-code"
      />
      <span className="block text-xs normal-case leading-relaxed tracking-normal text-muted">
        Un solo código por variante, sin comas, punto y coma ni tabulador. Se cifra y no se muestra después de guardar.
      </span>
    </label>
  );
}

/** Una línea = un código = una unidad de stock. */
export function AdminCodeLinesField({
  value,
  onChange,
  disabled,
}: {
  value: string;
  onChange: (next: string) => void;
  disabled: boolean;
}) {
  const lines = countCodePoolLines(value);
  return (
    <label className="block space-y-1.5">
      <span className="text-xs font-medium uppercase tracking-wide text-muted">Un código por línea</span>
      <textarea
        value={value}
        onChange={(e) => onChange(e.target.value)}
        rows={8}
        disabled={disabled}
        placeholder="Un código por línea."
        autoComplete="off"
        spellCheck={false}
        className={`${ADMIN_INPUT_CLASS} resize-y font-mono text-xs`}
      />
      <span className="text-xs tabular-nums text-muted" role="status" aria-live="polite">
        {lines} línea{lines === 1 ? "" : "s"} no vacía{lines === 1 ? "" : "s"} = {lines} código
        {lines === 1 ? "" : "s"}
      </span>
    </label>
  );
}

/**
 * Importación real de unidades (AC-INV-3/4): carga el lote según el tipo de entrega
 * manual y muestra el resultado del servidor con rechazos por fila (sin el valor
 * importado). Sin archivos ni selector de entrega: el tipo viene de la variante/producto.
 * El contenido nunca se registra ni se loguea en el cliente.
 */
export function AdminImportModal({
  open,
  onClose,
  variants,
  manualFulfillmentType,
  onSubmit,
}: AdminImportModalProps) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const [variantId, setVariantId] = useState("");
  const [text, setText] = useState("");
  const [accountRows, setAccountRows] = useState<AccountPoolRow[]>(() => [emptyAccountPoolRow()]);
  const [pending, setPending] = useState(false);
  const [outcome, setOutcome] = useState<ImportOutcome | null>(null);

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
      if (e.key === "Escape" && !pending) onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose, pending]);

  if (!open) return null;

  const selected = variants.some((option) => option.variantId === variantId)
    ? variantId
    : (variants[0]?.variantId ?? "");
  const selectedOption = variants.find((option) => option.variantId === selected);
  // Inventory options carry their own product type; the product drawer falls back to the prop.
  const fulfillmentType = selectedOption?.manualFulfillmentType ?? manualFulfillmentType;
  const isAccountMode = fulfillmentType === "account_pool";
  const isCodeMode = fulfillmentType === "code_pool";
  const isManualTopup = fulfillmentType === "manual_topup";
  const accountReady = accountPoolReadyCount(accountRows);
  const accountPartial = accountPoolHasPartialRow(accountRows);
  const manualTopupUnits = isManualTopup && /^\d+$/.test(text.trim()) ? Number(text.trim()) : 0;
  const lines = isAccountMode
    ? accountReady
    : isCodeMode
      ? countCodePoolLines(text)
      : isManualTopup
        ? manualTopupUnits
        : countUnits(text);
  const canSubmit = !pending && selected !== "" && lines > 0 && !(isAccountMode && accountPartial);

  async function handleSubmit() {
    if (!canSubmit) return;
    let submitText = text;
    if (isAccountMode) {
      const serialized = serializeAccountPoolRows(accountRows);
      if (!serialized.ok) return;
      submitText = serialized.text;
    }
    setPending(true);
    setOutcome(null);
    try {
      const result = await onSubmit({ variantId: selected, text: submitText });
      setOutcome(result);
      if (result.ok) {
        if (isAccountMode) {
          setAccountRows([emptyAccountPoolRow()]);
        } else {
          setText("");
        }
      }
    } finally {
      setPending(false);
    }
  }

  const rejectionList = outcome?.ok ? outcome.data.errors.slice(0, MAX_LISTED_REJECTIONS) : [];
  const hiddenRejections =
    outcome?.ok && outcome.data.errors.length > MAX_LISTED_REJECTIONS
      ? outcome.data.errors.length - MAX_LISTED_REJECTIONS
      : 0;

  const intro = isAccountMode
    ? "Cargá una cuenta por fila: completá Correo y Contraseña. Cada cuenta lista suma una unidad de stock."
    : isCodeMode
      ? "Un código por línea: cada línea no vacía es una unidad de stock; se descartan vacíos y duplicados."
      : isManualTopup
        ? "Indicá la cantidad de unidades de stock a cargar para esta variante."
        : "Una unidad por línea o separadas por coma; se descartan vacíos y duplicados. Cada valor válido es una unidad de stock.";

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      data-testid="admin-import-modal"
    >
      <button
        type="button"
        aria-label="Cerrar modal"
        className="absolute inset-0 bg-bg/80"
        onClick={pending ? undefined : onClose}
      />
      <div
        ref={panelRef}
        tabIndex={-1}
        className="relative z-10 flex max-h-[min(40rem,calc(100dvh-2rem))] w-full max-w-lg flex-col gap-4 overflow-y-auto overscroll-contain rounded-xl border border-surface bg-surface p-5 shadow-elevate-lg outline-none motion-safe:animate-[pns-panel-in_200ms_cubic-bezier(0.23,1,0.32,1)]"
      >
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <h2 id={titleId} className="text-base font-semibold text-text sm:text-lg">
              Importar unidades
            </h2>
            <p className="mt-1 text-sm text-muted">{intro}</p>
          </div>
          <button
            type="button"
            aria-label="Cerrar"
            onClick={onClose}
            disabled={pending}
            className={ADMIN_ICON_BTN_CLASS}
          >
            <AdminCloseIcon className="h-5 w-5" />
          </button>
        </div>

        {variants.length > 1 ? (
          <label className="block space-y-1.5">
            <span className="text-xs font-medium uppercase tracking-wide text-muted">Variante</span>
            <select
              value={selected}
              onChange={(e) => setVariantId(e.target.value)}
              disabled={pending}
              className={ADMIN_INPUT_CLASS}
            >
              {variants.map((option) => (
                <option key={option.variantId} value={option.variantId}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
        ) : variants.length === 1 ? (
          <div className="space-y-1">
            <span className="text-xs font-medium uppercase tracking-wide text-muted">Variante</span>
            <p className="text-sm font-medium text-text">{variants[0]!.label}</p>
          </div>
        ) : (
          <p className="text-xs leading-relaxed text-muted">Sin variantes de stock propio.</p>
        )}

        {isAccountMode ? (
          <AdminAccountRowsField rows={accountRows} onChange={setAccountRows} disabled={pending} />
        ) : isCodeMode ? (
          <AdminCodeLinesField value={text} onChange={setText} disabled={pending} />
        ) : isManualTopup ? (
          <label className="block space-y-1.5">
            <span className="text-xs font-medium uppercase tracking-wide text-muted">
              Stock disponible (unidades)
            </span>
            <input
              type="number"
              min={0}
              step={1}
              value={text}
              onChange={(e) => setText(e.target.value)}
              disabled={pending}
              placeholder="Ej: 10"
              className={`${ADMIN_INPUT_CLASS} tabular-nums`}
              data-testid="admin-import-stock-quantity"
            />
          </label>
        ) : (
          <label className="block space-y-1.5">
            <span className="text-xs font-medium uppercase tracking-wide text-muted">
              Datos de las unidades
            </span>
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={8}
              disabled={pending}
              placeholder="Una unidad por línea o separadas por coma."
              className={`${ADMIN_INPUT_CLASS} resize-y font-mono text-xs`}
            />
            <span className="text-xs tabular-nums text-muted" role="status" aria-live="polite">
              {lines} unidad{lines === 1 ? "" : "es"}
            </span>
          </label>
        )}

        <div aria-live="polite" className="space-y-2 empty:hidden">
          {outcome && !outcome.ok ? (
            <ConfigAlert tone="error">
              No se pudo importar ({outcome.error.code} · ref. {outcome.error.correlationId}).
            </ConfigAlert>
          ) : null}
          {outcome?.ok ? (
            <div className="space-y-2">
              <p
                role="status"
                className={`rounded-xl border px-3 py-2.5 text-sm leading-relaxed ${
                  outcome.data.rejected > 0
                    ? "border-warning/40 bg-warning/10 text-warning"
                    : "border-success/40 bg-success/10 text-success"
                }`}
              >
                {outcome.data.valid} guardado{outcome.data.valid === 1 ? "" : "s"} de{" "}
                {outcome.data.total}; {outcome.data.rejected} rechazado
                {outcome.data.rejected === 1 ? "" : "s"}.
              </p>
              {rejectionList.length > 0 ? (
                <div className="rounded-lg border border-surface bg-bg p-3">
                  <p className="text-xs font-medium uppercase tracking-wide text-muted">
                    Filas rechazadas
                  </p>
                  <ul className="mt-2 space-y-1 text-sm text-text">
                    {rejectionList.map((row) => (
                      <li key={`${row.row}-${row.reason}`} className="tabular-nums">
                        Fila {row.row}: {row.reason}
                        {row.detail ? ` (${row.detail})` : ""}
                      </li>
                    ))}
                  </ul>
                  {hiddenRejections > 0 ? (
                    <p className="mt-2 text-xs text-muted">y {hiddenRejections} más.</p>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>

        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" onClick={onClose} disabled={pending} className={ADMIN_SECONDARY_CTA_CLASS}>
            Cerrar
          </button>
          <button type="button" onClick={handleSubmit} className={ADMIN_CTA_CLASS} disabled={!canSubmit}>
            {pending ? "Importando…" : `Importar (${lines})`}
          </button>
        </div>
      </div>
    </div>
  );
}
