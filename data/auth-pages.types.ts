/**
 * Tipos de mocks tipados para pantallas auth (UI estática, sin runtime de sesión).
 */

/** Mensaje fijo del panel de marca en login/registro (sin carrusel). */
export type AuthMarketingMessage = {
  title: string;
  subtitle: string;
};

/** Arte real de juegos populares para el panel de marca. */
export type AuthGameArt = {
  id: string;
  name: string;
  href: string;
  imageSrc: string | null;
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
  marketing: AuthMarketingMessage;
  countries: CountryOption[];
  /** Código ISO del país default del PhoneInput */
  defaultCountryCode: string;
  forceFlags: AuthUiForceFlags;
};

export type AuthUiPreviewState = {
  showFieldError: boolean;
  showSubmitError: boolean;
  showLoading: boolean;
};
