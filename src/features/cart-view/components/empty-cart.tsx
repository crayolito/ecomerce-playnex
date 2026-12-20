import Link from "next/link";

const CTA_CLASS =
  "elevate-interactive inline-flex min-h-11 items-center justify-center rounded-lg bg-action px-5 py-2.5 text-sm font-medium text-text hover:brightness-125 active:brightness-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action";

export function EmptyCart() {
  return (
    <div
      data-testid="empty-cart"
      className="relative mx-auto flex w-full max-w-md flex-col items-center px-4 py-10 text-center sm:py-12"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-40"
        style={{
          backgroundImage:
            "radial-gradient(ellipse 80% 90% at 50% 0%, color-mix(in srgb, var(--color-brand) 28%, transparent), transparent 70%), radial-gradient(ellipse 55% 60% at 85% 30%, color-mix(in srgb, var(--color-action) 16%, transparent), transparent 65%)",
        }}
      />
      <div className="relative z-10 flex w-full flex-col items-center gap-4 rounded-2xl bg-surface px-5 py-8 shadow-elevate-md sm:gap-5 sm:px-6 sm:py-9">
        <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-bg text-muted shadow-elevate-sm sm:h-16 sm:w-16">
          <EmptyCartIcon />
        </div>
        <h2 className="text-xl font-semibold text-text">Tu carrito está vacío</h2>
        <p className="text-sm text-muted">
          Explorá el catálogo y agregá gift cards o recargas a tu carrito.
        </p>
        <Link href="/catalogo" className={CTA_CLASS}>
          Explorar catálogo
        </Link>
      </div>
    </div>
  );
}

function EmptyCartIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="32"
      height="32"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M6 6h15l-1.5 9h-12z" />
      <path d="M6 6l-1-3H2" />
      <circle cx="9" cy="20" r="1" />
      <circle cx="17" cy="20" r="1" />
    </svg>
  );
}
