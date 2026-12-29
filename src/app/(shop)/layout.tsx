import { GeoCurrencySync } from "@/features/shop-home/components/geo-currency-sync";
import { SkipLink } from "@/features/shop-home/components/skip-link";
import { StoreFooter } from "@/features/shop-home/components/store-footer";
import { StoreHeader } from "@/features/shop-home/components/store-header";
import { getShopChrome } from "@/features/shop-home/data/chrome";
import { resolveUserAvatar } from "@/features/account/lib/user-avatar";
import { loadUserAvatar } from "@/features/account/server/user-avatar";
import { shouldPromptBrowserGeolocation } from "@/lib/currency/request-geo";
import { getPool } from "@/lib/db/pool";
import { newCorrelationId } from "@/lib/errors/correlation";
import { logEvent } from "@/lib/log/app-log";
import { getSession } from "@/lib/session/get-session";

/**
 * Layout `(shop)`: único dueño del chrome (header/footer/main) para las 11
 * páginas del shop. Las lecturas son request-time (sesión/moneda/saldo), así
 * que nunca se prerenderiza.
 */
export const dynamic = "force-dynamic";

export default async function ShopLayout({ children }: LayoutProps<"/">) {
  const [chrome, avatarSrc, promptGeo] = await Promise.all([
    getShopChrome(),
    loadHeaderAvatarSrc(),
    shouldPromptBrowserGeolocation(),
  ]);
  const headerCategories = chrome.header.categories.visible
    ? chrome.header.categories.items
    : [];

  return (
    <div className="flex min-h-full flex-1 flex-col bg-bg text-text">
      <SkipLink />
      <StoreHeader
        hasSession={chrome.header.hasSession === true}
        avatarSrc={avatarSrc}
        categories={headerCategories}
        currencyLabel={chrome.currency.label}
        sellableCurrencies={chrome.currency.sellable}
        walletBalanceUsd={chrome.walletBalanceUsd}
        walletFxRate={chrome.walletFxRate}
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
      <GeoCurrencySync shouldPrompt={promptGeo} />
    </div>
  );
}

/** Avatar del header: preset guardado o michi default estable; nunca rompe el layout. */
async function loadHeaderAvatarSrc(): Promise<string | null> {
  try {
    const session = await getSession({ touch: false });
    if (!session) return null;
    const avatar = await loadUserAvatar(getPool(), session.userId);
    return resolveUserAvatar(avatar, session.userId);
  } catch (error) {
    logEvent("error", "header.avatar.error", {
      correlationId: newCorrelationId(),
      message: error instanceof Error ? error.message : "unknown",
    });
    return null;
  }
}
