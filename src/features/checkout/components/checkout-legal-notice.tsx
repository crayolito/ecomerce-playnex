type CheckoutLegalNoticeProps = {
  termsHref: string | null;
  privacyHref: string | null;
  className?: string;
};

function usableHref(href: string | null): string | null {
  if (!href || href === "#") return null;
  if (href.startsWith("/") && !href.startsWith("//")) return href;
  try {
    const parsed = new URL(href);
    return parsed.protocol === "https:" ? href : null;
  } catch {
    return null;
  }
}

/** Contrato legal completo: ambos enlaces publicados y utilizables. */
export function hasCompleteLegalContract(
  termsHref: string | null,
  privacyHref: string | null,
): boolean {
  return usableHref(termsHref) !== null && usableHref(privacyHref) !== null;
}

const LINK_CLASS =
  "font-medium text-action-text transition-[filter] duration-150 ease-out hover:brightness-125 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action";

/**
 * Aviso legal del checkout: si falta Términos o Privacidad, nunca se oculta en
 * silencio; muestra un aviso visible sin `href="#"` mientras el contenido se
 * publica. TODO(contenido): publicar `/terminos` y `/privacidad` desde
 * `/admin/paginas` para reemplazar el aviso por los enlaces reales.
 */
export function CheckoutLegalNotice({
  termsHref,
  privacyHref,
  className,
}: CheckoutLegalNoticeProps) {
  const terms = usableHref(termsHref);
  const privacy = usableHref(privacyHref);
  const missing: string[] = [];
  if (!terms) missing.push("Términos y condiciones");
  if (!privacy) missing.push("Política de privacidad");

  if (!terms && !privacy) {
    return (
      <p className={className} data-testid="checkout-legal-notice-pending">
        Las condiciones de compra (Términos y condiciones y Política de
        privacidad) están en revisión y se publicarán antes de habilitar el
        pago. Si tienes dudas, consulta con soporte.
      </p>
    );
  }

  return (
    <p className={className} data-testid="checkout-legal-notice">
      Al continuar aceptas{" "}
      {terms ? (
        <>
          los{" "}
          <a href={terms} className={LINK_CLASS}>
            Términos
          </a>
        </>
      ) : null}
      {terms && privacy ? " y " : null}
      {privacy ? (
        <>
          la{" "}
          <a href={privacy} className={LINK_CLASS}>
            Privacidad
          </a>
        </>
      ) : null}
      .{" "}
      {missing.length > 0 ? (
        <span data-testid="checkout-legal-notice-missing">
          Falta publicar: {missing.join(" y ")}.
        </span>
      ) : null}
    </p>
  );
}
