export type CredentialFieldLike = { label: string; value: string };

export function formatCredentialsText(fields: ReadonlyArray<CredentialFieldLike>): string {
  return fields.map((field) => `${field.label}: ${field.value}`).join("\n");
}
