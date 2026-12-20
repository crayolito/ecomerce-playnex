import type { KeyboardEvent, Ref } from "react";
import type { CheckoutPaymentMethod } from "../../../../data/checkout-pago.types";

type PaymentMethodCardProps = {
  method: CheckoutPaymentMethod;
  selected: boolean;
  onSelect: (id: CheckoutPaymentMethod["id"]) => void;
  /** Roving tabindex del radiogroup: solo un método es tab-stop. */
  tabIndex?: number;
  onKeyDown?: (event: KeyboardEvent<HTMLButtonElement>) => void;
  buttonRef?: Ref<HTMLButtonElement>;
};

/**
 * Tarjeta radio de método de pago.
 * Estado visual alineado a VariantCard (selected → border-action + elevate).
 */
export function PaymentMethodCard({
  method,
  selected,
  onSelect,
  tabIndex = 0,
  onKeyDown,
  buttonRef,
}: PaymentMethodCardProps) {
  return (
    <button
      ref={buttonRef}
      type="button"
      role="radio"
      aria-checked={selected}
      tabIndex={tabIndex}
      data-testid={
        selected ? "payment-method-card-selected" : "payment-method-card"
      }
      data-method-id={method.id}
      data-state={selected ? "selected" : "default"}
      onClick={() => onSelect(method.id)}
      onKeyDown={onKeyDown}
      className={[
        "flex min-h-16 w-full items-center gap-3 rounded-xl border px-3 py-3 text-left transition-[filter,border-color,background-color,box-shadow,transform] duration-150 ease-out",
        "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action",
        selected
          ? "elevate-interactive border-action bg-surface text-text shadow-elevate-sm"
          : "elevate-interactive border-surface bg-surface text-text hover:brightness-125 active:brightness-90",
      ].join(" ")}
    >
      <span className="flex h-10 w-14 shrink-0 items-center justify-center overflow-hidden rounded-md bg-bg">
        <MethodIcon method={method} />
      </span>

      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold text-text">
          {method.name}
        </span>
        <span className="mt-0.5 block text-xs text-muted">
          {method.description}
        </span>
      </span>

      {selected ? (
        <svg
          viewBox="0 0 24 24"
          width="16"
          height="16"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="shrink-0 text-action-text"
          aria-hidden="true"
        >
          <path d="M5 12l5 5L20 7" />
        </svg>
      ) : null}
    </button>
  );
}

function MethodIcon({ method }: { method: CheckoutPaymentMethod }) {
  const { icon } = method;

  if (icon.kind === "stroke") {
    if (icon.name === "binance") return <BinanceStrokeIcon />;
    if (icon.name === "qr") return <QrStrokeIcon />;
    return <WalletStrokeIcon />;
  }
  return <QrStrokeIcon />;
}

function BinanceStrokeIcon() {
  return (
    <svg
      width="28"
      height="28"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="text-muted"
      aria-hidden="true"
    >
      <path d="M12 3l3 3-3 3-3-3 3-3z" />
      <path d="M6.5 8.5l3 3-3 3-3-3 3-3z" />
      <path d="M17.5 8.5l3 3-3 3-3-3 3-3z" />
      <path d="M12 14l3 3-3 3-3-3 3-3z" />
      <path d="M9.5 12l2.5-2.5L14.5 12 12 14.5 9.5 12z" />
    </svg>
  );
}

function QrStrokeIcon() {
  return (
    <svg
      width="28"
      height="28"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="text-muted"
      aria-hidden="true"
    >
      <rect x="3" y="3" width="7" height="7" rx="1" />
      <rect x="14" y="3" width="7" height="7" rx="1" />
      <rect x="3" y="14" width="7" height="7" rx="1" />
      <path d="M14 14h3v3h-3z" />
      <path d="M20 14v3M14 20h3M20 20h1" />
    </svg>
  );
}

function WalletStrokeIcon() {
  return (
    <svg
      width="28"
      height="28"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="text-muted"
      aria-hidden="true"
    >
      <rect x="3" y="6" width="18" height="13" rx="2" />
      <path d="M3 10h18" />
      <path d="M16 14h2" />
    </svg>
  );
}
