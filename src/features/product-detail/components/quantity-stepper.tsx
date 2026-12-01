type QuantityStepperProps = {
  value: number;
  min?: number;
  max?: number;
  disabled?: boolean;
  onChange: (next: number) => void;
};

export function QuantityStepper({
  value,
  min = 1,
  max,
  disabled = false,
  onChange,
}: QuantityStepperProps) {
  const atMin = disabled || value <= min;
  const atMax =
    disabled || (typeof max === "number" ? value >= max : false);

  return (
    <div className="flex flex-col gap-2">
      <span id="qty-label" className="text-sm font-medium text-text">
        Cantidad
      </span>
      <div
        className={[
          "inline-flex items-center gap-1 rounded-lg bg-surface p-1",
          disabled ? "opacity-40" : "",
        ].join(" ")}
        role="group"
        aria-labelledby="qty-label"
        aria-disabled={disabled || undefined}
      >
        <button
          type="button"
          aria-label="Disminuir cantidad"
          disabled={atMin}
          onClick={() => onChange(Math.max(min, value - 1))}
          className="flex min-h-11 min-w-11 items-center justify-center rounded-md text-text transition-[filter] duration-150 ease-out hover:brightness-125 active:brightness-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:brightness-100"
        >
          <MinusIcon />
        </button>
        <span
          aria-live="polite"
          className="min-w-10 text-center text-sm font-medium tabular-nums text-text"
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
          className="flex min-h-11 min-w-11 items-center justify-center rounded-md text-text transition-[filter] duration-150 ease-out hover:brightness-125 active:brightness-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:brightness-100"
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
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M3.5 8h9"
        stroke="currentColor"
        strokeWidth="1.5"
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
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M8 3.5v9M3.5 8h9"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}
