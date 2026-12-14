/**
 * Enlace de salto al contenido principal (AC-HE-30): primer elemento enfocable
 * del layout; visible solo al recibir foco por teclado.
 */
export function SkipLink() {
  return (
    <a
      href="#contenido"
      data-testid="skip-link"
      className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:inline-flex focus:min-h-11 focus:items-center focus:rounded-lg focus:bg-action focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-text focus:outline focus:outline-2 focus:outline-offset-2 focus:outline-action"
    >
      Saltar al contenido
    </a>
  );
}
