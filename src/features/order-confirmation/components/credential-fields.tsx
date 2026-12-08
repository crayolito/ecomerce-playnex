"use client";

import type { CredentialFieldLike } from "../lib/format-credentials";
import { toast } from "@/components/toast";
import { ACCOUNT_SECONDARY_CTA_CLASS } from "@/features/account/lib/account-ui";
import { formatCredentialsText } from "../lib/format-credentials";
import { CopyIcon } from "./order-confirmation-icons";

type CredentialFieldsProps = {
  fields: ReadonlyArray<CredentialFieldLike>;
  /** Si true, muestra el título de la card a la izquierda del botón. */
  showTitle?: boolean;
  testId?: string;
};

export function CredentialFields({
  fields,
  showTitle = false,
  testId = "credential-fields",
}: CredentialFieldsProps) {
  async function handleCopy() {
    const text = formatCredentialsText(fields);
    try {
      await navigator.clipboard.writeText(text);
      toast.success("Credenciales copiadas");
    } catch {
      toast.error("No se pudieron copiar las credenciales");
    }
  }

  return (
    <div data-testid={testId} className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {showTitle ? (
          <h2
            id="credentials-heading"
            className="text-base font-semibold text-text sm:text-lg"
          >
            Credenciales entregadas
          </h2>
        ) : (
          <span className="sr-only">Credenciales</span>
        )}
        <button
          type="button"
          data-testid={`${testId}-copy`}
          onClick={handleCopy}
          className={`${ACCOUNT_SECONDARY_CTA_CLASS} gap-2 self-end sm:self-auto`}
        >
          <CopyIcon className="text-muted" />
          Copiar credenciales
        </button>
      </div>

      <dl className="grid gap-3 sm:grid-cols-2">
        {fields.map((field) => (
          <div
            key={field.label}
            className="flex flex-col gap-1 rounded-xl border border-surface bg-bg px-3 py-2.5"
          >
            <dt className="text-xs font-medium uppercase tracking-wide text-muted">
              {field.label}
            </dt>
            <dd className="break-all text-sm font-medium text-text tabular-nums">
              {field.value}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
