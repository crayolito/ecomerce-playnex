type QuantityStepperProps = {
  value: number;
  min?: number;
  max?: number;
  disabled?: boolean;
  onChange: (next: number) => void;
  /** Variante compacta para la barra fija móvil: etiqueta solo para lectores. */
  compact?: boolean;
  /** Id único del label cuando hay más de un stepper en la página. */
  labelId?: string;
};

export function QuantityStepper({
  value,
  min = 1,
  max,
  disabled = false,
  onChange,
  compact = false,
  labelId = "qty-label",
}: QuantityStepperProps) {
  const atMin = disabled || value <= min;
  const atMax =
    disabled || (typeof max === "number" ? value >= max : false);

  return (
    <div className={compact ? "flex items-center" : "flex flex-col gap-2"}>
      <span
        id={labelId}
        className={compact ? "sr-only" : "text-sm font-medium text-text"}
      >
        Cantidad
      </span>
      <div
        className={[
          "inline-flex items-center gap-1 self-start rounded-md border border-white/15 bg-bg p-1",
          disabled ? "opacity-40" : "",
        ].join(" ")}
        role="group"
        aria-labelledby={labelId}
        aria-disabled={disabled || undefined}
      >
        <button
          type="button"
          aria-label="Disminuir cantidad"
          disabled={atMin}
          onClick={() => onChange(Math.max(min, value - 1))}
          className="flex min-h-11 min-w-11 items-center justify-center rounded-sm text-text transition-[background-color] duration-150 ease-out hover:bg-surface active:bg-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action disabled:cursor-not-allowed disabled:opacity-40 motion-reduce:transition-none"
        >
          <MinusIcon />
        </button>
        <span
          aria-live="polite"
          className="min-w-10 text-center text-base font-semibold tabular-nums text-text"
        >
          {value}
        </span>
        <button
          type="button"
          aria-label="Aumentar cantidad"
          disabled={atMax}
          onClick={() =>
            onChange(
              typeof max === "number" ? Math.min(max, value + 1) : value + 1,
            )
          }
          className="flex min-h-11 min-w-11 items-center justify-center rounded-sm text-text transition-[background-color] duration-150 ease-out hover:bg-surface active:bg-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action disabled:cursor-not-allowed disabled:opacity-40 motion-reduce:transition-none"
        >
          <PlusIcon />
        </button>
      </div>
    </div>
  );
}

function MinusIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M5 12h14"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
    </svg>
  );
}

function PlusIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M12 5v14M5 12h14"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
    </svg>
  );
}
