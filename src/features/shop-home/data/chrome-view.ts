import { DEFAULT_HOME_CONTENT } from "../../../../data/home-editable";
import type { Destination } from "../../../../data/home-editable.types";
import { logEvent } from "../../../lib/log/app-log";
import { resolveImageSource, isSafeHttpsUrl } from "../lib/image-source";
import type { ResolvedDestination } from "./destinations";
import type { ResolveShopChromeInput, ResolvedShopChrome } from "./chrome-types";
import {
  queryActiveCategoriesByIds,
  replaceYear,
  resolveDestinationsSafely,
  resolveLink,
  resolveUtilityBar,
} from "./home-view-helpers";
import type {
  HomeViewWarning,
  ResolvedFooterGroup,
  ResolvedHeaderCategory,
  ResolvedHeaderPromo,
  ResolvedLink,
  ResolvedMenuLink,
} from "./home-view-types";

/** Resolución pura del chrome (con DB inyectada) compartida por layout y tests. */
export async function resolveShopChromeData(
  input: ResolveShopChromeInput,
): Promise<ResolvedShopChrome> {
  const logger = input.logger ?? logEvent;
  const content = input.content ?? DEFAULT_HOME_CONTENT;
  const currentYear = input.currentYear ?? new Date().getFullYear();
  const warnings: HomeViewWarning[] = [];
  const hasSession = input.hasSession ?? false;
  const header = content.chrome.header;

  const destinations: Destination[] = [];
  const take = (destination: Destination): number => {
    const index = destinations.length;
    destinations.push(destination);
    return index;
  };
  const menuIndexes = header.menu.map((link) => take(link.destination));
  const promoIndex = header.promo ? take(header.promo.destination) : -1;
  const footerIndexes = content.chrome.footer.groups.map((group) =>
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

  const logoSource = header.logo ?? {
    kind: "asset" as const,
    path: "/brand/logo.jpeg",
  };
  const logo = resolveImageSource(logoSource, {
    alt: header.logoAlt,
    cloudName: input.cloudName,
  });

  const menu: ResolvedMenuLink[] = [];
  header.menu.forEach((link, index) => {
    const resolved = resolveLink(resolvedDestinations[menuIndexes[index]]);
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

  let promo: ResolvedHeaderPromo | null = null;
  if (header.promo) {
    const resolved = resolveLink(resolvedDestinations[promoIndex]);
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
  const categories: ResolvedHeaderCategory[] = header.categories.items.flatMap(
    (item) => {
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
    },
  );

  const footerGroups: ResolvedFooterGroup[] =
    content.chrome.footer.groups.map((group, groupIndex) => {
      const links: ResolvedLink[] = [];
      group.links.forEach((link, linkIndex) => {
        const resolved = resolveLink(
          resolvedDestinations[footerIndexes[groupIndex][linkIndex]],
        );
        if (resolved.broken) {
          warnings.push({
            code: "DESTINATION_BROKEN",
            path: `chrome.footer.groups.${groupIndex}.links.${linkIndex}.destination`,
          });
          return;
        }
        if (hasSession && isLoginLink(link.destination, resolved.href, link.label)) {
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
    });

  const footerLogo = resolveImageSource(
    { kind: "asset", path: "/brand/logo.jpeg" },
    { alt: "PlaynexStore", cloudName: input.cloudName },
  );

  return {
    header: {
      hasSession,
      logo,
      logoAlt: header.logoAlt,
      menu,
      promo,
      utilityBar: resolveUtilityBar(header.utilityBar),
      categories: {
        visible: header.categories.visible && categories.length > 0,
        items: categories,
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
          social.url !== null && isSafeHttpsUrl(social.url) ? social.url : null,
      })),
      copyright: replaceYear(content.chrome.footer.copyrightText, currentYear),
      paymentMethods: (input.paymentMethods ?? []).map((method) => ({
        code: method.code,
        name: method.name,
      })),
    },
    supportWhatsapp: input.supportWhatsapp,
    supportEmail: input.supportEmail ?? null,
    manualFulfillmentAlertMinutes: input.manualFulfillmentAlertMinutes ?? null,
    legalLinks: input.legal.links,
    legalWarning: input.legal.warning,
    currency: {
      label: input.currencyState.effective ?? input.currencyState.adminDefault,
      sellable: [...input.currencyState.sellable],
    },
    walletBalanceUsd: input.walletBalanceUsd,
    walletFxRate: input.walletFxRate ?? null,
    currentYear,
    warnings,
  };
}

/** Con sesión activa el footer no repite «Iniciar sesión» (/login o configurado sin destino). */
function isLoginLink(
  destination: Destination,
  href: string | null,
  label: string,
): boolean {
  if (destination.type === "page" && destination.page === "login") return true;
  if (href === "/login") return true;
  return label.trim().toLocaleLowerCase("es") === "iniciar sesión";
}

