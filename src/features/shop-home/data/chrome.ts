import "server-only";
import { cache } from "react";
import type { Destination } from "../../../../data/home-editable.types";
import { getSession } from "../../../lib/session/get-session";
import type { Queryable } from "../../../lib/db/queryable";
import { getPool } from "../../../lib/db/pool";
import { newCorrelationId } from "../../../lib/errors/correlation";
import { logEvent } from "../../../lib/log/app-log";
import type { SessionDTO } from "../../../lib/session/types";
import { readGeoCountry } from "../../../lib/currency/request-geo";
import { resolveDestinations, type ResolvedDestination } from "./destinations";
import {
  loadChromeSnapshot,
  readCurrencyCookie,
  type ChromeCurrencyState,
} from "./chrome-snapshot";
import type { GetShopChromeDeps, ResolvedShopChrome } from "./chrome-types";
import { resolveShopChromeData } from "./chrome-view";
import { getPublishedHome } from "./home-published";
import { evaluateLegalLinks, getShopLegalLinks, type ShopLegalLinksState } from "./legal";
import { safeLogMessage } from "./home-view-helpers";

export type {
  GetShopChromeDeps,
  ResolveShopChromeInput,
  ResolvedShopChrome,
} from "./chrome-types";
export type { ChromeCurrencyState } from "./chrome-snapshot";
export { resolveShopChromeData } from "./chrome-view";

async function safeSession(
  load: () => Promise<SessionDTO | null>,
  logger: typeof logEvent,
): Promise<SessionDTO | null> {
  try {
    return await load();
  } catch (error) {
    logger("error", "home.session.error", {
      correlationId: newCorrelationId(),
      message: safeLogMessage(error),
    });
    return null;
  }
}

async function safePublishedHome(
  load: () => Promise<Awaited<ReturnType<typeof getPublishedHome>>>,
  logger: typeof logEvent,
): Promise<Awaited<ReturnType<typeof getPublishedHome>>> {
  try {
    return await load();
  } catch (error) {
    logger("error", "home.published.error", {
      correlationId: newCorrelationId(),
      message: safeLogMessage(error),
    });
    return null;
  }
}

async function safeLegalLinks(
  load: () => Promise<ShopLegalLinksState>,
  logger: typeof logEvent,
): Promise<ShopLegalLinksState> {
  try {
    return await load();
  } catch (error) {
    logger("error", "home.legal_links.error", {
      correlationId: newCorrelationId(),
      message: safeLogMessage(error),
    });
    return evaluateLegalLinks([]);
  }
}

/** Lectura request-time del chrome (sin dedupe entre requests: sesión/moneda son por request). */
export async function loadShopChrome(
  deps: GetShopChromeDeps = {},
): Promise<ResolvedShopChrome> {
  const db = deps.db ?? getPool();
  const logger = deps.logger ?? logEvent;
  const loadSession = deps.getSession ?? (() => getSession({ touch: false }));
  const loadPublished = deps.getPublishedHome ?? getPublishedHome;
  const loadLegal = deps.getShopLegalLinks ?? (() => getShopLegalLinks());
  const readCookie = deps.readCurrencyCookie ?? readCurrencyCookie;
  const readGeo = deps.readGeoCountry ?? readGeoCountry;

  const [published, session, legal, cookieCurrency, geoCountry] = await Promise.all([
    safePublishedHome(loadPublished, logger),
    safeSession(loadSession, logger),
    safeLegalLinks(loadLegal, logger),
    readCookie().catch(() => null),
    readGeo().catch(() => null),
  ]);

  const snapshot = await loadChromeSnapshot({
    db,
    userId: session?.userId ?? null,
    cookieCurrency,
    geoCountry,
    logger,
  });

  return resolveShopChromeData({
    db,
    content: published?.content ?? null,
    hasSession: Boolean(session),
    currencyState: snapshot.currencyState,
    supportWhatsapp: snapshot.supportWhatsapp,
    supportEmail: snapshot.supportEmail,
    manualFulfillmentAlertMinutes: snapshot.manualFulfillmentAlertMinutes,
    legal,
    walletBalanceUsd: snapshot.walletBalanceUsd,
    walletFxRate: snapshot.walletFxRate,
    paymentMethods: snapshot.paymentMethods,
    currentYear: deps.currentYear ?? new Date().getFullYear(),
    cloudName: deps.cloudName ?? process.env.CLOUDINARY_CLOUD_NAME,
    logger,
    resolveDestinations: deps.resolveDestinations ?? resolveDestinations,
    pageLookup: deps.pageLookup,
  });
}

const requestShopChrome = cache(async (): Promise<ResolvedShopChrome> => {
  return loadShopChrome();
});

/** Chrome único del layout `(shop)`, deduplicado por request con `React.cache`. */
export async function getShopChrome(): Promise<ResolvedShopChrome> {
  return requestShopChrome();
}

