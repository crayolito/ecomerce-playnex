"use client";

import { useId, useState, type FormEvent } from "react";
import { applyCheckoutDiscountCode } from "../lib/checkout-discount";

type DiscountCodeProps = {
  subtotalCentavos: number;
  appliedCode: string | null;
  onApplied: (code: string, discountCentavos: number) => void;
};

const APPLY_BTN =
  "inline-flex min-h-11 shrink-0 items-center justify-center rounded-lg bg-action px-4 py-2.5 text-sm font-medium text-text transition-[filter] duration-150 ease-out hover:brightness-125 active:brightness-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:brightness-100";

export function DiscountCode({
  subtotalCentavos,
  appliedCode,
  onApplied,
}: DiscountCodeProps) {
  const inputId = useId();
  const errorId = `${inputId}-error`;
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const result = applyCheckoutDiscountCode(value, subtotalCentavos);
    if (!result.ok) {
      setError("Código inválido");
      return;
    }
    setError(null);
    onApplied(result.code, result.discountCentavos);
  }

  return (
    <section
      data-testid="discount-code"
      className="rounded-2xl bg-surface p-3.5 shadow-elevate-md sm:p-4"
    >
      <h2 className="text-base font-semibold text-text">Código de descuento</h2>
      <form
        className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-start"
        onSubmit={handleSubmit}
        noValidate
      >
        <div className="min-w-0 flex-1">
          <label htmlFor={inputId} className="sr-only">
            Código de descuento
          </label>
          <input
            id={inputId}
            name="discountCode"
            type="text"
            autoComplete="off"
            value={value}
            placeholder="Ingresa tu código"
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? errorId : undefined}
            onChange={(event) => {
              setValue(event.target.value);
              if (error) setError(null);
            }}
            className={[
              "min-h-11 w-full rounded-lg border bg-bg px-3 py-2.5 text-base text-text placeholder:text-muted caret-action sm:text-sm",
              "transition-[border-color,filter] duration-150 ease-out",
              "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action",
              error ? "border-danger" : "border-surface",
            ].join(" ")}
          />
        </div>
        <button type="submit" className={APPLY_BTN}>
          Aplicar
        </button>
      </form>
      {error ? (
        <p id={errorId} role="alert" className="mt-2 text-xs text-danger">
          {error}
        </p>
      ) : null}
      {appliedCode && !error ? (
        <p className="mt-2 text-xs text-success" role="status">
          Código {appliedCode} aplicado
        </p>
      ) : null}
    </section>
  );
}
