"use client";

import { useId, useMemo, useState, type FocusEvent } from "react";
import type { CountryOption } from "../../../../data/auth-pages.types";
import { getDefaultCountry } from "../../../../data/auth-pages";

type PhoneInputProps = {
  countries: CountryOption[];
  defaultCountryCode: string;
  phone: string;
  onPhoneChange: (value: string) => void;
  onCountryChange?: (country: CountryOption) => void;
  onFocus?: (event: FocusEvent<HTMLElement>) => void;
  onBlur?: () => void;
  showError?: boolean;
  errorId?: string;
  id?: string;
};

/** Solo dígitos — validación visual, sin formato real de teléfono. */
function digitsOnly(value: string): string {
  return value.replace(/\D/g, "");
}

export function PhoneInput({
  countries,
  defaultCountryCode,
  phone,
  onPhoneChange,
  onCountryChange,
  onFocus,
  onBlur,
  showError = false,
  errorId,
  id,
}: PhoneInputProps) {
  const generatedId = useId();
  const phoneId = id ?? generatedId;
  const countrySelectId = `${phoneId}-country`;

  const initial = useMemo(
    () => getDefaultCountry(countries, defaultCountryCode),
    [countries, defaultCountryCode],
  );
  const [countryCode, setCountryCode] = useState(initial.code);

  const selected =
    countries.find((country) => country.code === countryCode) ?? initial;

  return (
    <div
      data-testid="phone-input"
      className={[
        "flex min-h-11 overflow-hidden rounded-md border bg-surface",
        "transition-[border-color] duration-150 ease-out focus-within:border-action",
        showError ? "border-danger" : "border-white/15",
      ].join(" ")}
    >
      <label htmlFor={countrySelectId} className="sr-only">
        Código de país
      </label>
      <select
        id={countrySelectId}
        value={selected.code}
        aria-invalid={showError || undefined}
        onChange={(event) => {
          const next =
            countries.find((country) => country.code === event.target.value) ??
            initial;
          setCountryCode(next.code);
          onCountryChange?.(next);
        }}
        onBlur={onBlur}
        className="min-h-11 min-w-[7.5rem] shrink-0 border-r border-white/10 bg-surface px-2 text-base tabular-nums text-text caret-action focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-action"
      >
        {countries.map((country) => (
          <option key={country.code} value={country.code}>
            {country.code} {country.dialCode}
          </option>
        ))}
      </select>

      <input
        id={phoneId}
        name="phone"
        type="tel"
        inputMode="numeric"
        autoComplete="tel-national"
        value={phone}
        placeholder="Número"
        aria-invalid={showError || undefined}
        aria-describedby={showError && errorId ? errorId : undefined}
        onChange={(event) => onPhoneChange(digitsOnly(event.target.value))}
        onFocus={onFocus}
        onBlur={onBlur}
        className="min-h-11 min-w-0 flex-1 bg-transparent px-3 text-base text-text placeholder:text-muted caret-action sm:text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-action"
      />
    </div>
  );
}
