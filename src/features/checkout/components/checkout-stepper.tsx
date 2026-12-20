export type CheckoutStep = 1 | 2 | 3;

const STEPS: ReadonlyArray<{ number: CheckoutStep; label: string }> = [
  { number: 1, label: "Datos" },
  { number: 2, label: "Pago" },
  { number: 3, label: "Confirmación" },
];

/** Stepper visible del flujo de compra: Datos → Pago → Confirmación. */
export function CheckoutStepper({ current }: { current: CheckoutStep }) {
  return (
    <nav aria-label="Pasos del checkout" data-testid="checkout-stepper">
      <ol className="flex flex-wrap items-center gap-2 text-xs sm:text-sm">
        {STEPS.map((step, index) => {
          const isCurrent = step.number === current;
          const isDone = step.number < current;
          return (
            <li key={step.number} className="flex items-center gap-2">
              {index > 0 ? (
                <span aria-hidden="true" className="text-muted">
                  →
                </span>
              ) : null}
              <span
                aria-current={isCurrent ? "step" : undefined}
                className={[
                  "inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 font-medium",
                  isCurrent
                    ? "bg-action text-text"
                    : isDone
                      ? "border border-white/10 bg-surface text-text"
                      : "text-muted",
                ].join(" ")}
              >
                <span className="tabular-nums" aria-hidden="true">
                  {step.number}
                </span>
                <span>{step.label}</span>
              </span>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
