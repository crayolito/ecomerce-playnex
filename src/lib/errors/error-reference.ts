export function referenceOf(error: unknown): string | null {
  if (typeof error !== "object" || error === null) return null;
  const digest = (error as { digest?: unknown }).digest;
  if (typeof digest !== "string") return null;
  const trimmed = digest.trim();
  return trimmed.length > 0 ? trimmed : null;
}
