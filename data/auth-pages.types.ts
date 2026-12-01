/**
 * Tipos de mocks tipados para pantallas auth (UI estática, sin runtime de sesión).
 */

/** Íconos del MarketingPanel — el SVG vive en el componente; acá solo el id. */
export type MarketingSlideIconId = "savings" | "instant_topup" | "history";

export type MarketingSlide = {
  id: string;
  iconId: MarketingSlideIconId;
  title: string;
  subtitle: string;
};

export type CountryOption = {
  /** ISO 3166-1 alpha-2 */
  code: string;
  /** Incluye el signo + (ej. "+591") */
  dialCode: string;
  /** Nombre corto para el select */
  label: string;
};

/**
 * Allowlist de `?error=` para preview de estados UI.
 * Valores fuera de la lista se ignoran (caen a flags de mock).
 */
export const AUTH_ERROR_QUERY_VALUES = ["field", "submit", "loading"] as const;

export type AuthErrorQueryValue = (typeof AUTH_ERROR_QUERY_VALUES)[number];

export type AuthUiForceFlags = {
  forceFieldError: boolean;
  forceSubmitError: boolean;
  forceLoading: boolean;
};

export type AuthPagesMocks = {
  slides: MarketingSlide[];
  countries: CountryOption[];
  /** Código ISO del país default del PhoneInput */
  defaultCountryCode: string;
  forceFlags: AuthUiForceFlags;
  /** Intervalo de autoplay del MarketingPanel (ms); rango Must 3000–4000 */
  marketingAutoplayMs: number;
};

export type AuthUiPreviewState = {
  showFieldError: boolean;
  showSubmitError: boolean;
  showLoading: boolean;
};
