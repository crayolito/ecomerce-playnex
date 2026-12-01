import type {
  AuthErrorQueryValue,
  AuthPagesMocks,
  AuthUiForceFlags,
  AuthUiPreviewState,
  CountryOption,
} from "./auth-pages.types";
import { AUTH_ERROR_QUERY_VALUES } from "./auth-pages.types";

/**
 * Fuente única de mocks para auth-pages (slides, países, flags de preview).
 * Prohibido duplicar listas en componentes.
 *
 * Precedencia de estados UI: query `?error=` (allowlist) overridea `forceFlags`
 * del mock. Sin query válida → se usan los flags (default false).
 */
export const authPagesMocks: AuthPagesMocks = {
  slides: [
    {
      id: "slide-savings",
      iconId: "savings",
      title: "Ahorrá en cada recarga",
      subtitle:
        "Precios claros en PlayNexStore: compará y cargá saldo sin sorpresas en el total.",
    },
    {
      id: "slide-instant",
      iconId: "instant_topup",
      title: "Recarga instantánea",
      subtitle:
        "Confirmás el pago y el código o saldo llega al instante a tu cuenta o correo.",
    },
    {
      id: "slide-history",
      iconId: "history",
      title: "Historial siempre a mano",
      subtitle:
        "Revisá pedidos anteriores y recomprá lo que ya usás, sin empezar de cero.",
    },
  ],
  countries: [
    { code: "BO", dialCode: "+591", label: "Bolivia" },
    { code: "AR", dialCode: "+54", label: "Argentina" },
    { code: "CL", dialCode: "+56", label: "Chile" },
    { code: "PE", dialCode: "+51", label: "Perú" },
    { code: "PY", dialCode: "+595", label: "Paraguay" },
    { code: "UY", dialCode: "+598", label: "Uruguay" },
  ],
  defaultCountryCode: "BO",
  forceFlags: {
    forceFieldError: false,
    forceSubmitError: false,
    forceLoading: false,
  },
  marketingAutoplayMs: 3500,
};

export function getDefaultCountry(
  countries: CountryOption[] = authPagesMocks.countries,
  defaultCode: string = authPagesMocks.defaultCountryCode,
): CountryOption {
  return (
    countries.find((country) => country.code === defaultCode) ?? countries[0]
  );
}

export function parseAuthErrorQuery(
  value: string | undefined | null,
): AuthErrorQueryValue | null {
  if (!value) return null;
  return (AUTH_ERROR_QUERY_VALUES as readonly string[]).includes(value)
    ? (value as AuthErrorQueryValue)
    : null;
}

/**
 * Query allowlist overridea flags de mock (preview en URL).
 * Ambos caminos pueden forzar el mismo resultado visual.
 */
export function resolveAuthUiPreviewState(
  queryError: string | undefined | null,
  flags: AuthUiForceFlags = authPagesMocks.forceFlags,
): AuthUiPreviewState {
  const parsed = parseAuthErrorQuery(queryError);
  if (parsed === "field") {
    return {
      showFieldError: true,
      showSubmitError: false,
      showLoading: false,
    };
  }
  if (parsed === "submit") {
    return {
      showFieldError: false,
      showSubmitError: true,
      showLoading: false,
    };
  }
  if (parsed === "loading") {
    return {
      showFieldError: false,
      showSubmitError: false,
      showLoading: true,
    };
  }
  return {
    showFieldError: flags.forceFieldError,
    showSubmitError: flags.forceSubmitError,
    showLoading: flags.forceLoading,
  };
}
