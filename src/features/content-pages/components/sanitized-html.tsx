import type { ReactElement } from "react";

export type SanitizedHtmlProps = {
  html: string;
  className?: string;
};

/**
 * Único sink de HTML en `src/`. Recibe HTML ya sanitizado por el servidor:
 * este componente no re-sanitiza ni importa `sanitize-html`/`server-only`.
 */
export function SanitizedHtml({ html, className }: SanitizedHtmlProps): ReactElement {
  return <div className={className} dangerouslySetInnerHTML={{ __html: html }} />;
}
