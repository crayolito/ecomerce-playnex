import type { PaymentMethod } from "../../../../data/shop-home.types";

type PaymentMethodsProps = {
  label: string;
  methods: readonly PaymentMethod[];
};

type MethodIconKind = "binance" | "qr" | "wallet" | "generic";

function resolveIconKind(method: PaymentMethod): MethodIconKind {
  const key = `${method.id} ${method.name}`.toLowerCase();
  if (key.includes("binance")) return "binance";
  if (key.includes("qr")) return "qr";
  if (key.includes("wallet") || key.includes("billetera") || key.includes("saldo")) {
    return "wallet";
  }
  return "generic";
}

function PaymentMethodIcon({ method }: { method: PaymentMethod }) {
  const kind = resolveIconKind(method);
  if (kind === "binance") {
    return (
      <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M12 3l3 3-3 3-3-3 3-3z" />
        <path d="M6.5 8.5l3 3-3 3-3-3 3-3z" />
        <path d="M17.5 8.5l3 3-3 3-3-3 3-3z" />
        <path d="M12 14l3 3-3 3-3-3 3-3z" />
      </svg>
    );
  }
  if (kind === "qr") {
    return (
      <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="3" y="3" width="7" height="7" rx="1" />
        <rect x="14" y="3" width="7" height="7" rx="1" />
        <rect x="3" y="14" width="7" height="7" rx="1" />
        <path d="M14 14h3v3h-3z" />
        <path d="M20 14v3M14 20h3M20 20h1" />
      </svg>
    );
  }
  if (kind === "wallet") {
    return (
      <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="3" y="6" width="18" height="13" rx="2" />
        <path d="M3 10h18" />
        <path d="M16 14h2" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="2.5" y="5" width="19" height="14" rx="2" />
      <path d="M2.5 10h19" />
    </svg>
  );
}

export function PaymentMethods({ label, methods }: PaymentMethodsProps) {
  if (methods.length === 0) return null;
  return (
    <section
      aria-labelledby="payment-methods-heading"
      className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 sm:py-10"
    >
      <h2
        id="payment-methods-heading"
        className="mb-4 text-sm font-medium uppercase tracking-wide text-muted"
      >
        {label}
      </h2>
      <ul className="flex flex-wrap items-center gap-3">
        {methods.map((method) => (
          <li
            key={method.id}
            data-testid="payment-method-chip"
            data-method-id={method.id}
            className="inline-flex items-center gap-2 rounded-lg bg-surface px-3 py-2 shadow-elevate-sm"
          >
            <span className="text-muted">
              <PaymentMethodIcon method={method} />
            </span>
            <span className="text-sm font-medium text-text">{method.name}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
