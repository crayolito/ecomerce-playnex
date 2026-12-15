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

const LINK_CLASS =
  "font-medium text-action-text transition-[filter] duration-150 ease-out hover:brightness-125 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action";

/**
 * Aviso legal del checkout (O1 2026-12-14): si un enlace no está publicado, se
 * omite sin bloquear el checkout; nunca se renderiza `href="#"`.
 */
export function CheckoutLegalNotice({
  termsHref,
  privacyHref,
  className,
}: CheckoutLegalNoticeProps) {
  const terms = usableHref(termsHref);
  const privacy = usableHref(privacyHref);
  if (!terms && !privacy) return null;

  return (
    <p className={className}>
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
      .
    </p>
  );
}
