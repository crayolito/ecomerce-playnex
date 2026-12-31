import "server-only";
import { cache } from "react";
import {
  DEFAULT_HOME_CONTENT,
} from "../../../../data/home-editable";
import type {
  Destination,
  Feature,
  HomeContent,
  HomeSection,
  PaymentMethodItem,
} from "../../../../data/home-editable.types";
import { readStoreCurrencyState } from "../../../lib/currency/read-currency";
import {
  DEFAULT_STORE_CURRENCY,
  type StoreCurrency,
} from "../../../lib/currency/store-currency";
import {
  loadEnabledPaymentRowsSafe,
  toHomePaymentMethodItems,
} from "../../checkout/lib/enabled-payment-methods";
import { getPool } from "../../../lib/db/pool";
import type { Queryable } from "../../../lib/db/queryable";
import { newCorrelationId } from "../../../lib/errors/correlation";
import { logEvent } from "../../../lib/log/app-log";
import { getSession } from "../../../lib/session/get-session";
import type { PriceRegion } from "../../../lib/currency/region-pricing";
import { readPriceRegion } from "../../../lib/currency/request-geo";
import type { SessionDTO } from "../../../lib/session/types";
import { isSafeHttpsUrl, resolveImageSource } from "../lib/image-source";
import {
  resolveDestinations,
  type ResolvedDestination,
} from "./destinations";
import { resolveOperationalHome } from "./home-operational";
import { resolvePromotionsSection } from "./home-promotions";
import {
  queryActiveCategoriesByIds,
  replaceYear,
  resolveDestinationsSafely,
  resolveLink,
  resolveUtilityBar,
  safeLogMessage,
} from "./home-view-helpers";
import type {
  HomeViewData,
  HomeViewWarning,
  ResolvedCategoryTile,
  ResolvedHeroGameTile,
  ResolvedFooterGroup,
  ResolvedHeroSlide,
  ResolvedHomeSection,
  ResolvedLink,
  ResolvedMenuLink,
  ResolvedShopHeader,
} from "./home-view-types";
import { getPublishedHome } from "./home-published";
import { getShopChrome } from "./chrome";

export type {
  HomeViewData,
  HomeViewWarning,
  ResolvedDisplayPrice,
  ResolvedFooterGroup,
  ResolvedHeroSlide,
  ResolvedHomeSection,
  ResolvedImage,
  ResolvedLink,
  ResolvedMenuLink,
  ResolvedPromoItem,
  ResolvedPromoProduct,
  ResolvedShopFooter,
  ResolvedShopHeader,
} from "./home-view-types";

export type ResolveHomeViewInput = {
  db: Queryable;
  /** `null` ⇒ sin publicada: DEFAULT_HOME_CONTENT + bootstrap de destacados reales. */
  content: HomeContent | null;
  sourceVersion?: number | null;
  session: SessionDTO | null;
  currency: StoreCurrency;
  region?: PriceRegion;
  /** Métodos reales habilitados en `payment_methods`; `[]` los oculta. */
  paymentMethods?: readonly PaymentMethodItem[];
  cloudName?: string;
  currentYear?: number;
  logger?: typeof logEvent;
  /** Datos operativos reales del chrome (aviso de entrega manual, soporte). */
  manualFulfillmentAlertMinutes?: number | null;
  supportWhatsapp?: string | null;
  supportEmail?: string | null;
  /** Activa el armado de tiles de categoría / arte popular (Home page). Default false. */
  operational?: boolean;
  resolveDestinations?: (
    inputs: readonly Destination[],
  ) => Promise<ResolvedDestination[]>;
  pageLookup?: (slugs: string[]) => Promise<string[]>;
};

/** Resolución pura (con DB inyectada) de la vista Home; usada por `getHomeView` y preview. */
export async function resolveHomeView(
  input: ResolveHomeViewInput,
): Promise<HomeViewData> {
  const logger = input.logger ?? logEvent;
  const bootstrap = input.content === null;
  const content = input.content ?? DEFAULT_HOME_CONTENT;
  const currentYear = input.currentYear ?? new Date().getFullYear();
  const warnings: HomeViewWarning[] = [];

  const heroSectionIndex = content.sections.findIndex((s) => s.type === "hero");
  const heroSection =
    heroSectionIndex >= 0
      ? (content.sections[heroSectionIndex] as Extract<HomeSection, { type: "hero" }>)
      : null;

  const destinations: Destination[] = [];
  const take = (destination: Destination): number => {
    const index = destinations.length;
    destinations.push(destination);
    return index;
  };

  const heroDestIndexes = (heroSection?.slides ?? []).map((slide) =>
    take(slide.destination),
  );
  const header = content.chrome.header;
  const menuDestIndexes = header.menu.map((link) => take(link.destination));
  const promoDestIndex = header.promo ? take(header.promo.destination) : -1;
  const footerGroupLinkIndexes = content.chrome.footer.groups.map((group) =>
    group.links.map((link) => take(link.destination)),
  );

  const resolvedDestinations = await resolveDestinationsSafely(
    input.db,
    destinations,
    warnings,
    {
      resolveDestinations: input.resolveDestinations,
      pageLookup: input.pageLookup,
      logger,
    },
  );

  const headerLogoSource = header.logo ?? {
    kind: "asset" as const,
    path: "/brand/logo.jpeg",
  };
  const headerLogo = resolveImageSource(headerLogoSource, {
    alt: header.logoAlt,
    cloudName: input.cloudName,
  });

  const menu: ResolvedMenuLink[] = [];
  header.menu.forEach((link, index) => {
    const resolved = resolveLink(resolvedDestinations[menuDestIndexes[index]]);
    if (resolved.broken) {
      warnings.push({
        code: "DESTINATION_BROKEN",
        path: `chrome.header.menu.${index}.destination`,
      });
      return;
    }
    menu.push({
      id: link.id,
      label: link.label,
      href: resolved.href,
      external: resolved.external,
      ...(resolved.rel ? { rel: resolved.rel } : {}),
    });
  });

  let promo: ResolvedShopHeader["promo"] = null;
  if (header.promo) {
    const resolved = resolveLink(resolvedDestinations[promoDestIndex]);
    if (resolved.broken) {
      warnings.push({
        code: "DESTINATION_BROKEN",
        path: "chrome.header.promo.destination",
      });
    } else {
      promo = {
        id: "header-promo",
        message: header.promo.message,
        ctaLabel: header.promo.ctaLabel,
        href: resolved.href,
        external: resolved.external,
        ...(resolved.rel ? { rel: resolved.rel } : {}),
        icon: header.promo.icon,
        active: header.promo.active,
      };
    }
  }

  const categoryIds = header.categories.items.map((item) => item.categoryId);
  const categoriesById = await queryActiveCategoriesByIds(
    input.db,
    [...new Set(categoryIds)],
    logger,
  );
  const resolvedCategories = header.categories.items.flatMap((item) => {
    const row = categoriesById.get(item.categoryId);
    if (!row) return [];
    return [
      {
        id: row.id,
        label: row.name,
        href: `/categoria/${row.slug}`,
        icon: item.icon,
        description: item.description,
      },
    ];
  });

  const footerGroups: ResolvedFooterGroup[] = content.chrome.footer.groups.map(
    (group, groupIndex) => {
      const links: ResolvedLink[] = [];
      group.links.forEach((link, linkIndex) => {
        const resolved = resolveLink(
          resolvedDestinations[footerGroupLinkIndexes[groupIndex][linkIndex]],
        );
        if (resolved.broken) {
          warnings.push({
            code: "DESTINATION_BROKEN",
            path: `chrome.footer.groups.${groupIndex}.links.${linkIndex}.destination`,
          });
          return;
        }
        links.push({
          label: link.label,
          href: resolved.href,
          external: resolved.external,
          ...(resolved.rel ? { rel: resolved.rel } : {}),
        });
      });
      return { title: group.title, links };
    },
  );

  const footerLogo = resolveImageSource(
    { kind: "asset", path: "/brand/logo.jpeg" },
    { alt: "PlaynexStore", cloudName: input.cloudName },
  );

  let categoryTiles: ResolvedCategoryTile[] | undefined;
  let heroGames: ResolvedHeroGameTile[] | undefined;
  if (input.operational === true) {
    const operational = await resolveOperationalHome(input, logger);
    categoryTiles = operational.categoryTiles;
    heroGames = operational.heroGames;
  }

  const sections: ResolvedHomeSection[] = [];
  for (let index = 0; index < content.sections.length; index += 1) {
    const section = content.sections[index];
    if (section.type === "hero") {
      const slides: ResolvedHeroSlide[] = [];
      section.slides.forEach((slide, slideIndex) => {
        const resolved = resolveLink(
          resolvedDestinations[heroDestIndexes[slideIndex]],
        );
        if (resolved.broken) {
          warnings.push({
            code: "DESTINATION_BROKEN",
            path: `sections.${index}.slides.${slideIndex}.destination`,
          });
          return;
        }
        const image = resolveImageSource(slide.image, {
          alt: slide.alt,
          cloudName: input.cloudName,
        });
        slides.push({
          id: slide.id,
          src: image.src,
          alt: image.alt,
          width: image.width,
          height: image.height,
          href: resolved.href,
          external: resolved.external,
          ...(resolved.rel ? { rel: resolved.rel } : {}),
          durationMs: slide.durationMs,
          active: slide.active,
        });
      });
      sections.push({
        type: "hero",
        visible: section.visible,
        autoplay: section.autoplay,
        slides,
      });
    } else if (section.type === "promotions") {
      sections.push(
        await resolvePromotionsSection(section, {
          db: input.db,
          cloudName: input.cloudName,
          session: input.session,
          currency: input.currency,
          region: input.region,
          bootstrap,
          logger,
          warnings,
          sectionIndex: index,
        }),
      );
    } else if (section.type === "why_us") {
      const features: Feature[] = section.features.map((feature) => ({
        id: feature.id,
        icon: feature.icon,
        title: feature.title,
        description: feature.description,
      }));
      sections.push({
        type: "why_us",
        visible: section.visible,
        title: section.title,
        subtitle: section.subtitle,
        features,
      });
    } else {
      sections.push({
        type: "payments",
        visible: section.visible,
        label: section.label,
        methods: input.paymentMethods ?? [],
      });
    }
  }

  return {
    sourceVersion: input.sourceVersion ?? null,
    currentYear,
    sections,
    ...(categoryTiles !== undefined ? { categories: categoryTiles } : {}),
    ...(heroGames !== undefined ? { heroGames } : {}),
    facts: {
      manualAlertMinutes: input.manualFulfillmentAlertMinutes ?? null,
      supportWhatsapp: input.supportWhatsapp ?? null,
      supportEmail: input.supportEmail ?? null,
    },
    chrome: {
      header: {
        hasSession: Boolean(input.session),
        logo: headerLogo,
        logoAlt: header.logoAlt,
        menu,
        promo,
        utilityBar: resolveUtilityBar(header.utilityBar),
        categories: {
          visible: header.categories.visible && resolvedCategories.length > 0,
          items: resolvedCategories,
        },
      },
      footer: {
        logo: footerLogo,
        description: content.chrome.footer.description,
        groups: footerGroups,
        socials: content.chrome.footer.socials.map((social) => ({
          network: social.network,
          label: social.label,
          url:
            social.url !== null && isSafeHttpsUrl(social.url)
              ? social.url
              : null,
        })),
        copyright: replaceYear(
          content.chrome.footer.copyrightText,
          currentYear,
        ),
        paymentMethods: (input.paymentMethods ?? []).map((method) => ({
          code: method.id,
          name: method.name,
        })),
      },
    },
    warnings,
  };
}

async function safeSession(): Promise<SessionDTO | null> {
  try {
    return await getSession({ touch: false });
  } catch (error) {
    logEvent("error", "home.session.error", {
      correlationId: newCorrelationId(),
      message: safeLogMessage(error),
    });
    return null;
  }
}

async function safePaymentMethods(): Promise<PaymentMethodItem[]> {
  const rows = await loadEnabledPaymentRowsSafe(
    getPool(),
    "home.payment_methods.error",
  );
  return toHomePaymentMethodItems(rows);
}

async function safeCurrency(): Promise<StoreCurrency> {
  try {
    const state = await readStoreCurrencyState();
    return state.effective ?? state.adminDefault;
  } catch (error) {
    logEvent("error", "home.currency.error", {
      correlationId: newCorrelationId(),
      message: safeLogMessage(error),
    });
    return DEFAULT_STORE_CURRENCY;
  }
}

async function safeOperationalFacts(): Promise<{
  manualAlertMinutes: number | null;
  supportWhatsapp: string | null;
  supportEmail: string | null;
}> {
  try {
    const chrome = await getShopChrome();
    return {
      manualAlertMinutes: chrome.manualFulfillmentAlertMinutes ?? null,
      supportWhatsapp: chrome.supportWhatsapp,
      supportEmail: chrome.supportEmail ?? null,
    };
  } catch (error) {
    logEvent("error", "home.operational.error", {
      correlationId: newCorrelationId(),
      message: safeLogMessage(error),
    });
    return { manualAlertMinutes: null, supportWhatsapp: null, supportEmail: null };
  }
}

const requestHomeView = cache(async (): Promise<HomeViewData> => {
  const [published, session, currency, paymentMethods, facts, region] = await Promise.all([
    getPublishedHome(),
    safeSession(),
    safeCurrency(),
    safePaymentMethods(),
    safeOperationalFacts(),
    readPriceRegion(),
  ]);
  return resolveHomeView({
    db: getPool(),
    content: published?.content ?? null,
    sourceVersion: published?.version ?? null,
    session,
    currency,
    region,
    paymentMethods,
    manualFulfillmentAlertMinutes: facts.manualAlertMinutes,
    supportWhatsapp: facts.supportWhatsapp,
    supportEmail: facts.supportEmail,
    operational: true,
    cloudName: process.env.CLOUDINARY_CLOUD_NAME,
    currentYear: new Date().getFullYear(),
    resolveDestinations,
  });
});

/** Vista Home request-time, deduplicada por request con `React.cache`. */
export async function getHomeView(): Promise<HomeViewData> {
  return requestHomeView();
}
