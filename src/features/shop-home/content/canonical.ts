import { createHash } from "node:crypto";
import type { HomeContent } from "../../../../data/home-editable.types";

type JsonValue =
  | string
  | number
  | boolean
  | null
  | JsonValue[]
  | { [key: string]: JsonValue };

function sortJson(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortJson);
  if (value !== null && typeof value === "object") {
    const source = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(source).sort()) {
      sorted[key] = sortJson(source[key]);
    }
    return sorted;
  }
  return value;
}

/**
 * Serialización canónica del contenido: keys ordenadas lexicográficamente,
 * sin whitespace. Estable para hashes y comparaciones de no-op.
 */
export function canonicalizeHomeContent(content: HomeContent): string {
  return JSON.stringify(sortJson(content) as JsonValue);
}

/** sha256 hex del JSON canónico (auditoría y detección de publish no-op). */
export function contentHash(content: HomeContent): string {
  return createHash("sha256")
    .update(canonicalizeHomeContent(content), "utf8")
    .digest("hex");
}
