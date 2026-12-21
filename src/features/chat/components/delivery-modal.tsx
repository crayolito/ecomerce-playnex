"use client";

import { useEffect, useId, useRef, useState } from "react";
import { CloseIcon } from "@/components/ui/icons";
import type {
  ChatDeliveryAccount,
  ChatDeliveryContextItemDTO,
  ChatMessageDTO,
} from "../domain/types";
import {
  accountDraftsFromFields,
  deliveryApiErrorMessage,
  deliveryTypeLabel,
  emptyAccountDraft,
  validateAccountPoolInput,
  validateCodePoolInput,
  type AccountDraftInput,
} from "../lib/chat-ui";

type DraftPayload =
  | { orderItemId: string; codes: string[] }
  | { orderItemId: string; accounts: ChatDeliveryAccount[] };

function initialCodeText(item: ChatDeliveryContextItemDTO): string {
  const fields = item.draft?.fields;
  return fields?.kind === "code_pool" ? fields.codes.join("\n") : "";
}

function initialAccounts(item: ChatDeliveryContextItemDTO): AccountDraftInput[] {
  const fields = item.draft?.fields;
  if (fields?.kind === "account_pool") {
    return accountDraftsFromFields(fields.accounts, item.quantity);
  }
  return Array.from({ length: item.quantity }, () => emptyAccountDraft());
}

const INPUT_CLASS =
  "min-h-10 w-full rounded-lg border border-surface bg-bg px-3 text-base text-text placeholder:text-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action disabled:opacity-60 sm:text-sm";

/**
 * Modal de entrega manual por chat (S7): `code_pool` con un código por línea
 * (contador N/cantidad, sin vacíos ni duplicados) o `account_pool` con
 * `quantity` bloques numerados (Correo* y Contraseña* obligatorios). Si el
 * ítem ya tiene borrador se prellena y al enviar actualiza el mismo mensaje
 * `delivery` del hilo.
 */
export function DeliveryModal({
  conversationId,
  item,
  onClose,
  onSent,
}: {
  conversationId: string;
  item: ChatDeliveryContextItemDTO;
  onClose: () => void;
  onSent: (message: ChatMessageDTO, orderItemId: string) => void;
}) {
  const baseId = useId();
  const titleId = `${baseId}-title`;
  const descId = `${baseId}-desc`;
  const panelRef = useRef<HTMLDivElement>(null);

  const [codeText, setCodeText] = useState(() => initialCodeText(item));
  const [accounts, setAccounts] = useState<AccountDraftInput[]>(() =>
    initialAccounts(item),
  );
  const [submitting, setSubmitting] = useState(false);
  const [submitAttempted, setSubmitAttempted] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !submitting) onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onClose, submitting]);

  useEffect(() => {
    const focusable = panelRef.current?.querySelector<HTMLElement>(
      "textarea, input",
    );
    focusable?.focus();
  }, []);

  const codeValidation =
    item.manualFulfillmentType === "code_pool"
      ? validateCodePoolInput(codeText, item.quantity)
      : null;
  const accountValidation =
    item.manualFulfillmentType === "account_pool"
      ? validateAccountPoolInput(accounts, item.quantity)
      : null;
  const isValid =
    item.manualFulfillmentType === "code_pool"
      ? Boolean(codeValidation?.ok)
      : Boolean(accountValidation?.ok);
  const showCodeError =
    codeValidation !== null &&
    !codeValidation.ok &&
    (codeText.trim().length > 0 || submitAttempted);
  const showAccountError =
    accountValidation !== null &&
    !accountValidation.ok &&
    (submitAttempted ||
      accounts.some(
        (account) =>
          account.email.trim().length > 0 ||
          account.password.trim().length > 0 ||
          account.profile.trim().length > 0 ||
          account.cutoffDate.trim().length > 0,
      ));

  function updateAccount(index: number, patch: Partial<AccountDraftInput>) {
    setAccounts((prev) =>
      prev.map((account, i) => (i === index ? { ...account, ...patch } : account)),
    );
  }

  async function sendDraft(payload: DraftPayload) {
    setSubmitting(true);
    setApiError(null);
    try {
      const res = await fetch(
        `/api/chat/conversations/${encodeURIComponent(conversationId)}/delivery-draft`,
        {
          method: "POST",
          headers: { "content-type": "application/json", accept: "application/json" },
          cache: "no-store",
          body: JSON.stringify(payload),
        },
      );
      const body = (await res.json().catch(() => ({}))) as {
        data?: ChatMessageDTO;
        code?: string;
        detail?: string;
      };
      if (!res.ok || !body.data) {
        setApiError(deliveryApiErrorMessage(body.code, body.detail));
        return;
      }
      onSent(body.data, item.orderItemId);
    } catch {
      setApiError(deliveryApiErrorMessage(undefined));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    setSubmitAttempted(true);
    setApiError(null);
    if (item.manualFulfillmentType === "code_pool") {
      const checked = validateCodePoolInput(codeText, item.quantity);
      if (!checked.ok) return;
      await sendDraft({ orderItemId: item.orderItemId, codes: checked.codes });
      return;
    }
    if (item.manualFulfillmentType === "account_pool") {
      const checked = validateAccountPoolInput(accounts, item.quantity);
      if (!checked.ok) return;
      await sendDraft({ orderItemId: item.orderItemId, accounts: checked.accounts });
    }
  }

  return (
    <div
      data-testid="delivery-modal"
      className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4"
    >
      <button
        type="button"
        aria-label="Cerrar modal de entrega"
        tabIndex={-1}
        onClick={() => {
          if (!submitting) onClose();
        }}
        className="absolute inset-0 cursor-default bg-bg/80"
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
        className="relative flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-2xl border border-surface bg-surface shadow-elevate-lg sm:rounded-2xl"
      >
        <header className="flex items-start justify-between gap-3 border-b border-surface px-4 py-3 sm:px-5">
          <div className="min-w-0">
            <h2 id={titleId} className="text-base font-semibold text-text">
              {item.hasDraft ? "Editar entrega" : "Entrega"} ·{" "}
              {deliveryTypeLabel(item.manualFulfillmentType)}
            </h2>
            <p id={descId} className="mt-0.5 break-words text-xs text-muted">
              {item.productTitle}
              {item.variantName ? ` · ${item.variantName}` : ""} · cantidad{" "}
              <span className="tabular-nums">{item.quantity}</span>
            </p>
          </div>
          <button
            type="button"
            data-testid="delivery-modal-close"
            onClick={onClose}
            disabled={submitting}
            aria-label="Cerrar"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-surface bg-bg text-text hover:border-action/40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action disabled:opacity-50"
          >
            <CloseIcon size={20} />
          </button>
        </header>

        <form
          className="flex flex-col gap-4 overflow-y-auto px-4 py-4 sm:px-5"
          onSubmit={(event) => void handleSubmit(event)}
          noValidate
        >
          {item.manualFulfillmentType === "code_pool" && codeValidation ? (
            <div className="space-y-2">
              <div className="flex items-end justify-between gap-2">
                <label
                  htmlFor={`${baseId}-codes`}
                  className="text-sm font-medium text-text"
                >
                  Un código por línea
                </label>
                <span
                  data-testid="delivery-code-counter"
                  aria-live="polite"
                  className={`rounded-full border border-surface bg-bg px-2.5 py-0.5 text-xs tabular-nums ${
                    codeValidation.ok ? "text-success" : "text-muted"
                  }`}
                >
                  {codeValidation.count}/{item.quantity}
                </span>
              </div>
              <textarea
                id={`${baseId}-codes`}
                name="codes"
                value={codeText}
                onChange={(event) => setCodeText(event.target.value)}
                rows={Math.max(4, Math.min(item.quantity + 1, 10))}
                disabled={submitting}
                spellCheck={false}
                autoComplete="off"
                placeholder={"CODIGO-1\nCODIGO-2"}
                aria-invalid={showCodeError ? true : undefined}
                aria-describedby={`${baseId}-codes-help`}
                className="min-h-28 w-full resize-y rounded-lg border border-surface bg-bg px-3 py-2 font-mono text-base text-text placeholder:text-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action disabled:opacity-60 sm:text-sm"
              />
              <p
                id={`${baseId}-codes-help`}
                className="text-xs leading-relaxed text-muted"
              >
                Ingresa exactamente{" "}
                <span className="tabular-nums">{item.quantity}</span>{" "}
                {item.quantity === 1 ? "código" : "códigos"}, uno por línea, sin
                líneas vacías ni duplicados. El comprador verá este mensaje en el
                chat.
              </p>
              {showCodeError ? (
                <p
                  role="alert"
                  data-testid="delivery-code-error"
                  className="text-sm text-danger"
                >
                  {codeValidation.message}
                </p>
              ) : null}
              <p className="text-[11px] leading-snug text-muted">
                Cada código puede tener hasta 500 caracteres y no puede incluir
                &lt; ni &gt;.
              </p>
            </div>
          ) : null}

          {item.manualFulfillmentType === "account_pool" && accountValidation ? (
            <div className="space-y-3">
              <p className="text-sm leading-relaxed text-text">
                Completa los datos de{" "}
                {item.quantity === 1
                  ? "la cuenta"
                  : `las ${item.quantity} cuentas`}
                . El correo y la contraseña son obligatorios en cada una.
              </p>
              {accounts.map((account, index) => {
                const errors =
                  showAccountError && !accountValidation.ok
                    ? (accountValidation.fieldErrors[index] ?? {})
                    : {};
                const prefix = `${baseId}-account-${index}`;
                return (
                  <fieldset
                    key={index}
                    data-testid="delivery-account-block"
                    className="space-y-2.5 rounded-xl border border-surface bg-bg/40 p-3"
                  >
                    <legend className="px-1 text-xs font-semibold uppercase tracking-wide text-muted">
                      Cuenta {index + 1} de {item.quantity}
                    </legend>
                    <div className="grid gap-2.5 sm:grid-cols-2">
                      <div className="space-y-1">
                        <label
                          htmlFor={`${prefix}-email`}
                          className="text-xs font-medium text-text"
                        >
                          Correo *
                        </label>
                        <input
                          id={`${prefix}-email`}
                          name={`account-${index}-email`}
                          type="email"
                          value={account.email}
                          onChange={(event) =>
                            updateAccount(index, { email: event.target.value })
                          }
                          required
                          disabled={submitting}
                          autoComplete="off"
                          placeholder="cuenta@ejemplo.com"
                          aria-invalid={errors.email ? true : undefined}
                          aria-describedby={
                            errors.email ? `${prefix}-email-error` : undefined
                          }
                          className={INPUT_CLASS}
                        />
                        {errors.email ? (
                          <p
                            id={`${prefix}-email-error`}
                            className="text-xs text-danger"
                          >
                            {errors.email}
                          </p>
                        ) : null}
                      </div>
                      <div className="space-y-1">
                        <label
                          htmlFor={`${prefix}-password`}
                          className="text-xs font-medium text-text"
                        >
                          Contraseña *
                        </label>
                        <input
                          id={`${prefix}-password`}
                          name={`account-${index}-password`}
                          type="text"
                          value={account.password}
                          onChange={(event) =>
                            updateAccount(index, { password: event.target.value })
                          }
                          required
                          disabled={submitting}
                          autoComplete="off"
                          spellCheck={false}
                          aria-invalid={errors.password ? true : undefined}
                          aria-describedby={
                            errors.password
                              ? `${prefix}-password-error`
                              : undefined
                          }
                          className={INPUT_CLASS}
                        />
                        {errors.password ? (
                          <p
                            id={`${prefix}-password-error`}
                            className="text-xs text-danger"
                          >
                            {errors.password}
                          </p>
                        ) : null}
                      </div>
                      <div className="space-y-1">
                        <label
                          htmlFor={`${prefix}-profile`}
                          className="text-xs font-medium text-text"
                        >
                          Perfil (opcional)
                        </label>
                        <input
                          id={`${prefix}-profile`}
                          name={`account-${index}-profile`}
                          type="text"
                          value={account.profile}
                          onChange={(event) =>
                            updateAccount(index, { profile: event.target.value })
                          }
                          disabled={submitting}
                          autoComplete="off"
                          placeholder="Ej. Perfil infantil"
                          aria-invalid={errors.profile ? true : undefined}
                          className={INPUT_CLASS}
                        />
                        {errors.profile ? (
                          <p className="text-xs text-danger">{errors.profile}</p>
                        ) : null}
                      </div>
                      <div className="space-y-1">
                        <label
                          htmlFor={`${prefix}-cutoff`}
                          className="text-xs font-medium text-text"
                        >
                          Fecha de corte (opcional)
                        </label>
                        <input
                          id={`${prefix}-cutoff`}
                          name={`account-${index}-cutoff`}
                          type="text"
                          value={account.cutoffDate}
                          onChange={(event) =>
                            updateAccount(index, {
                              cutoffDate: event.target.value,
                            })
                          }
                          disabled={submitting}
                          autoComplete="off"
                          placeholder="Ej. 15/01/2027"
                          aria-invalid={errors.cutoffDate ? true : undefined}
                          className={INPUT_CLASS}
                        />
                        {errors.cutoffDate ? (
                          <p className="text-xs text-danger">
                            {errors.cutoffDate}
                          </p>
                        ) : null}
                      </div>
                    </div>
                  </fieldset>
                );
              })}
              {showAccountError && !accountValidation.ok ? (
                <p
                  role="alert"
                  data-testid="delivery-account-error"
                  className="text-sm text-danger"
                >
                  {accountValidation.message}
                </p>
              ) : null}
            </div>
          ) : null}

          {apiError ? (
            <p
              role="alert"
              aria-live="assertive"
              data-testid="delivery-modal-error"
              className="rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-sm text-danger"
            >
              {apiError}
            </p>
          ) : null}

          <footer className="flex flex-col-reverse gap-2 border-t border-surface pt-4 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="inline-flex min-h-11 items-center justify-center rounded-lg border border-surface bg-bg px-4 text-sm font-medium text-text hover:border-action/40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action disabled:opacity-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              data-testid="delivery-submit"
              disabled={submitting || !isValid}
              className="inline-flex min-h-11 items-center justify-center rounded-lg bg-action px-5 text-sm font-medium text-text hover:brightness-110 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action disabled:cursor-not-allowed disabled:opacity-50"
            >
              {submitting ? "Enviando…" : "Enviar"}
            </button>
          </footer>
        </form>
      </div>
    </div>
  );
}
