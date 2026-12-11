/**
 * Log de aplicación en UNA línea JSON con campos planos: es lo único que un
 * backend de logs puede filtrar por atributo (`correlationId`, `route`…).
 * Los strings se recortan para que un mensaje de error no arrastre un dump.
 */
export type LogLevel = "info" | "warn" | "error";

type FieldValue = string | number | boolean | null | undefined;

const MAX_FIELD = 300;

/** Credenciales embebidas en un DSN: nunca deben llegar ni al log. */
const DSN_RE = /\b([a-z][a-z0-9+.-]*):\/\/[^\s/:@]+:[^\s/@]+@/gi;

export function describeError(error: unknown): string {
  const text =
    error instanceof Error
      ? `${error.name}: ${error.message}`
      : typeof error === "string"
        ? error
        : "unknown error";
  return text.replace(DSN_RE, "$1://***@");
}

export function logEvent(
  level: LogLevel,
  event: string,
  fields: Record<string, FieldValue> = {},
): void {
  const line: Record<string, FieldValue> = {
    ts: new Date().toISOString(),
    level,
    event,
  };
  for (const [key, value] of Object.entries(fields)) {
    if (value === undefined) continue;
    line[key] = typeof value === "string" ? value.slice(0, MAX_FIELD) : value;
  }
  const text = JSON.stringify(line);
  if (level === "error") console.error(text);
  else if (level === "warn") console.warn(text);
  else console.log(text);
}
