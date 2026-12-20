import type { PaymentMethod } from "../../../../data/shop-home.types";
import {
  BinanceIcon,
  CreditCardIcon,
  QrIcon,
  WalletIcon,
} from "@/components/ui/icons";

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
  if (kind === "binance") return <BinanceIcon size={20} />;
  if (kind === "qr") return <QrIcon size={20} />;
  if (kind === "wallet") return <WalletIcon size={20} />;
  return <CreditCardIcon size={20} />;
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
        className="mb-4 text-sm font-medium text-muted"
      >
        {label}
      </h2>
      <ul className="flex flex-wrap items-center gap-3">
        {methods.map((method) => (
          <li
            key={method.id}
            data-testid="payment-method-chip"
            data-method-id={method.id}
            className="inline-flex items-center gap-2 rounded-lg border border-white/10 bg-surface px-3 py-2 shadow-elevate-sm"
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
