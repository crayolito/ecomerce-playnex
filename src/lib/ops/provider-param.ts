/**
 * `?provider=` de los ticks de proveedores (AC-OPS45). Puro: no toca BD ni
 * entorno; el handler valida el nombre contra `provider_accounts`.
 */
export const PROVIDER_PARAM_RE = /^[a-z][a-z0-9_]{1,31}$/;
export const DEFAULT_PROVIDER = "zonamovie";

export type ProviderParam =
  | { readonly ok: true; readonly provider: string; readonly explicit: boolean }
  | { readonly ok: false };

export function readProviderParam(url: string): ProviderParam {
  const raw = new URL(url).searchParams.get("provider");
  if (raw === null) return { ok: true, provider: DEFAULT_PROVIDER, explicit: false };
  if (!PROVIDER_PARAM_RE.test(raw)) return { ok: false };
  return { ok: true, provider: raw, explicit: true };
}
