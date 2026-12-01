import type { CredentialField } from "../../../../data/order-confirmation.types";

/**
 * Arma el texto plano para copiar al portapapeles.
 * Un campo por línea: "Label: valor".
 */
export function formatCredentialsText(fields: CredentialField[]): string {
  return fields.map((field) => `${field.label}: ${field.value}`).join("\n");
}
