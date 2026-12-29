import type { Destination, HomeContent } from "../../../../data/home-editable.types";
import type { PublishedLegalLink } from "../../content-pages/data/legal-links";
import type { StoreCurrency } from "../../../lib/currency/store-currency";
import type { Queryable } from "../../../lib/db/queryable";
import type { logEvent } from "../../../lib/log/app-log";
import type { ResolvedDestination } from "./destinations";
import type { ChromeCurrencyState } from "./chrome-snapshot";
import type {
  HomeViewWarning,
  ResolvedShopFooter,
  ResolvedShopHeader,
} from "./home-view-types";
import type { ShopLegalLinksState } from "./legal";


export type GetShopChromeDeps = {
  db?: Queryable;
  logger?: typeof logEvent;
  getPublishedHome?: () => Promise<Awaited<ReturnType<typeof import("./home-published").getPublishedHome>>>;
  getSession?: () => Promise<import("../../../lib/session/types").SessionDTO | null>;
  getShopLegalLinks?: () => Promise<ShopLegalLinksState>;
  readCurrencyCookie?: () => Promise<string | null>;
  readGeoCountry?: () => Promise<string | null>;
  currentYear?: number;
  cloudName?: string;
  resolveDestinations?: (
    inputs: readonly Destination[],
  ) => Promise<ResolvedDestination[]>;
  pageLookup?: (slugs: string[]) => Promise<string[]>;
};

export type ResolvedShopChrome = {
  header: ResolvedShopHeader;
  footer: ResolvedShopFooter;
  supportWhatsapp: string | null;
  supportEmail: string | null;
  manualFulfillmentAlertMinutes: number | null;
  legalLinks: PublishedLegalLink[];
  legalWarning: string | null;
  currency: {
    label: StoreCurrency;
    sellable: StoreCurrency[];
  };
  walletBalanceUsd: string | null;
  walletFxRate: string | null;
  currentYear: number;
  warnings: HomeViewWarning[];
};

export type ResolveShopChromeInput = {
  db: Queryable;
  content: HomeContent | null;
  hasSession?: boolean;
  currencyState: ChromeCurrencyState;
  supportWhatsapp: string | null;
  supportEmail?: string | null;
  manualFulfillmentAlertMinutes?: number | null;
  legal: ShopLegalLinksState;
  walletBalanceUsd: string | null;
  walletFxRate?: string | null;
  /** Métodos de pago habilitados (del snapshot); default `[]`. */
  paymentMethods?: readonly { code: string; name: string }[];
  currentYear?: number;
  cloudName?: string;
  logger?: typeof logEvent;
  resolveDestinations?: (
    inputs: readonly Destination[],
  ) => Promise<ResolvedDestination[]>;
  pageLookup?: (slugs: string[]) => Promise<string[]>;
};

