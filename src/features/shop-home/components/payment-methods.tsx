import Image from "next/image";
import type { PaymentMethod } from "../../../../data/shop-home.types";

type PaymentMethodsProps = {
  label: string;
  methods: readonly PaymentMethod[];
};

export function PaymentMethods({ label, methods }: PaymentMethodsProps) {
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
            className="rounded-lg bg-surface px-3 py-2 shadow-elevate-sm"
            title={method.name}
          >
            <Image
              src={method.imageSrc}
              alt={method.imageAlt}
              width={method.imageWidth}
              height={method.imageHeight}
              unoptimized
              className="h-8 w-auto sm:h-10"
            />
          </li>
        ))}
      </ul>
    </section>
  );
}
