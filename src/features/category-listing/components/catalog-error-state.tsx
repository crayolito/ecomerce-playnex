import { catalogErrorCopy } from "../../product-detail/lib/catalog-error-copy";

type CatalogErrorStateProps = {
  /** `code` del error de negocio; el texto sale del catálogo de copy, nunca del servidor. */
  code: string;
};

export function CatalogErrorState({ code }: CatalogErrorStateProps) {
  return (
    <div
      data-testid="catalog-error-state"
      data-error-code={code}
      role="alert"
      className="flex flex-col items-center justify-center rounded-lg border border-white/10 bg-surface px-6 py-16 text-center shadow-elevate-sm"
    >
      <p className="text-h3 font-semibold text-text">{catalogErrorCopy(code)}</p>
    </div>
  );
}
