import { SkipLink } from "@/features/shop-home/components/skip-link";
import { StoreFooter } from "@/features/shop-home/components/store-footer";
import { StoreHeader } from "@/features/shop-home/components/store-header";
import { getShopChrome } from "@/features/shop-home/data/chrome";

/**
 * Layout `(shop)`: único dueño del chrome (header/footer/main) para las 11
 * páginas del shop. Las lecturas son request-time (sesión/moneda/saldo), así
 * que nunca se prerenderiza.
 */
export const dynamic = "force-dynamic";

export default async function ShopLayout({ children }: LayoutProps<"/">) {
  const chrome = await getShopChrome();
  const headerCategories = chrome.header.categories.visible
    ? chrome.header.categories.items
    : [];

  return (
    <div className="flex min-h-full flex-1 flex-col bg-bg text-text">
      <SkipLink />
      <StoreHeader
        hasSession={chrome.header.hasSession === true}
        categories={headerCategories}
        currencyLabel={chrome.currency.label}
        sellableCurrencies={chrome.currency.sellable}
        walletBalanceCentavos={chrome.walletBalanceCentavos}
        cartCount={0}
        promo={chrome.header.promo}
        menu={chrome.header.menu}
        logo={chrome.header.logo}
        logoAlt={chrome.header.logoAlt}
        utilityBar={chrome.header.utilityBar}
      />
      <main
        id="contenido"
        className="flex w-full flex-1 flex-col"
        tabIndex={-1}
      >
        {children}
      </main>
      <StoreFooter
        logo={chrome.footer.logo}
        description={chrome.footer.description}
        groups={chrome.footer.groups}
        socials={chrome.footer.socials}
        copyright={chrome.footer.copyright}
        supportWhatsapp={chrome.supportWhatsapp}
        legalLinks={chrome.legalLinks}
        paymentMethods={chrome.footer.paymentMethods}
        currentYear={chrome.currentYear}
      />
    </div>
  );
}
