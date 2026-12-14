import { HomeView } from "@/features/shop-home/components/home-view";
import { SkipLink } from "@/features/shop-home/components/skip-link";
import { StoreFooter } from "@/features/shop-home/components/store-footer";
import { StoreHeader } from "@/features/shop-home/components/store-header";
import type { HomeViewData } from "@/features/shop-home/data/home-view-types";
import type { ShopLegalLinksState } from "@/features/shop-home/data/legal";
import type { StoreCurrency } from "@/lib/currency/store-currency";

type AdminHomePreviewProps = {
  data: HomeViewData;
  source: { version: number | null; status: string | null };
  currency: StoreCurrency;
  legal: ShopLegalLinksState;
  supportWhatsapp: string | null;
};

/**
 * Render completo del home en modo preview: chrome + secciones reales, sin
 * mutaciones ni links navegables (`inert`) y con banner/warnings visibles.
 */
export function AdminHomePreview({
  data,
  source,
  currency,
  legal,
  supportWhatsapp,
}: AdminHomePreviewProps) {
  const headerCategories = data.chrome.header.categories.visible
    ? data.chrome.header.categories.items
    : [];
  const versionLabel =
    source.version === null ? "contenido por defecto" : `versión ${source.version} (${source.status ?? "sin estado"})`;

  return (
    <div
      data-testid="admin-home-preview"
      className="flex min-h-full flex-1 flex-col bg-bg text-text"
    >
      <div
        role="status"
        data-testid="admin-home-preview-banner"
        className="border-b border-warning/40 bg-surface px-4 py-3 text-sm text-text"
      >
        <strong>Vista previa — no publicado</strong>
        <span className="ml-2 text-muted">Mostrando {versionLabel}.</span>
      </div>

      {data.warnings.length > 0 ? (
        <section
          aria-label="Destinos con problemas en la vista previa"
          data-testid="admin-home-preview-warnings"
          className="border-b border-surface px-4 py-3 text-sm text-muted"
        >
          <p className="font-semibold text-text">
            Destinos rotos o no publicados ({data.warnings.length})
          </p>
          <ul className="mt-1 list-disc pl-5">
            {data.warnings.map((warning, index) => (
              <li key={`${warning.code}-${warning.path}-${index}`}>
                {warning.code}: {warning.path}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {legal.warning ? (
        <p
          role="note"
          data-testid="admin-home-preview-legal-warning"
          className="border-b border-surface px-4 py-3 text-sm text-muted"
        >
          {legal.warning}
        </p>
      ) : null}

      <div inert data-testid="admin-home-preview-content">
        <SkipLink />
        <StoreHeader
          categories={headerCategories}
          currencyLabel={currency}
          sellableCurrencies={[currency]}
          walletBalanceCentavos={null}
          cartCount={0}
          promo={data.chrome.header.promo}
          menu={data.chrome.header.menu}
          logo={data.chrome.header.logo}
          logoAlt={data.chrome.header.logoAlt}
        />
        <main id="contenido" className="flex w-full flex-1 flex-col" tabIndex={-1}>
          <HomeView data={data} />
        </main>
        <StoreFooter
          logo={data.chrome.footer.logo}
          description={data.chrome.footer.description}
          groups={data.chrome.footer.groups}
          socials={data.chrome.footer.socials}
          copyright={data.chrome.footer.copyright}
          supportWhatsapp={supportWhatsapp}
          legalLinks={legal.links}
          currentYear={data.currentYear}
        />
      </div>
    </div>
  );
}
