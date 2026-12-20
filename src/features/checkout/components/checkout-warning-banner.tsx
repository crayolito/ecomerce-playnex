/**
 * Advertencia de correo justo arriba del CTA de pago.
 */
export function CheckoutWarningBanner() {
  return (
    <div
      data-testid="checkout-warning"
      role="note"
      className="flex gap-2.5 rounded-lg border border-white/10 bg-surface px-3 py-2.5"
    >
      <WarningIcon />
      <p className="text-sm leading-relaxed text-muted">
        Revisa que tu correo sea correcto antes de continuar: ahí enviaremos tu
        producto y las credenciales de acceso. Una vez confirmado el pago, no
        podremos reenviarlo a otra dirección.
      </p>
    </div>
  );
}

function WarningIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="mt-0.5 shrink-0 text-warning"
      aria-hidden="true"
    >
      <path d="M12 3l9 16H3L12 3z" />
      <path d="M12 10v4" />
      <path d="M12 17h.01" />
    </svg>
  );
}
