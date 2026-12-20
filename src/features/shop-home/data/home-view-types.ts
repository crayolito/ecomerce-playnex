import type { StoreCurrency } from "../../../lib/currency/store-currency";
import type {
  CategoryIconId,
  Feature,
  FooterSocialNetwork,
  PaymentMethodItem,
} from "../../../../data/home-editable.types";

export type ResolvedImage = {
  src: string;
  width: number;
  height: number;
  alt: string;
};

export type ResolvedLink = {
  label: string;
  href: string | null;
  external: boolean;
  rel?: "noopener noreferrer";
};

export type ResolvedHeroSlide = {
  id: string;
  src: string;
  alt: string;
  width: number;
  height: number;
  href: string | null;
  external: boolean;
  rel?: "noopener noreferrer";
  durationMs: number;
  active: boolean;
};

export type ResolvedPromoProduct = {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  categoryName: string | null;
  categorySlug: string | null;
  imageSrc: string;
  imageAlt: string;
  imageWidth: number;
  imageHeight: number;
  isAvailable: boolean;
  variantIds: string[];
  /** Fecha ISO de creación (badge «Nueva»). Opcional para mocks/tests. */
  createdAt?: string | null;
  /** Unidades vendidas en pedidos pagados de los últimos 30 días (ranking de badges). */
  sales30d?: number;
};

export type ResolvedDisplayPrice =
  | {
      ok: true;
      amount: string;
      currency: StoreCurrency;
      isFrom: boolean;
    }
  | { ok: false; code: string };

export type ResolvedPromoItem = {
  id: string;
  ribbon: string | null;
  /** Badge automático (S3) cuando no hay ribbon manual. */
  badge?: string | null;
  product: ResolvedPromoProduct;
  displayPrice: ResolvedDisplayPrice;
};

export type ResolvedHomeSection =
  | {
      type: "hero";
      visible: boolean;
      autoplay: boolean;
      slides: ResolvedHeroSlide[];
    }
  | {
      type: "promotions";
      visible: boolean;
      title: string;
      subtitle: string;
      status: "ok" | "error";
      errorCode: string | null;
      items: ResolvedPromoItem[];
    }
  | {
      type: "why_us";
      visible: boolean;
      title: string;
      subtitle: string;
      features: Feature[];
    }
  | {
      type: "payments";
      visible: boolean;
      label: string;
      methods: readonly PaymentMethodItem[];
    };

export type ResolvedHeaderCategory = {
  id: string;
  label: string;
  href: string;
  icon: CategoryIconId;
  description: string;
};

export type ResolvedHeaderPromo = {
  id: string;
  message: string;
  ctaLabel: string;
  href: string | null;
  external: boolean;
  rel?: "noopener noreferrer";
  icon: CategoryIconId;
  active: boolean;
};

export type ResolvedMenuLink = {
  id: string;
  label: string;
  href: string | null;
  external: boolean;
  rel?: "noopener noreferrer";
};

export type ResolvedFooterGroup = {
  title: string;
  links: ResolvedLink[];
};

export type ResolvedFooterSocial = {
  network: FooterSocialNetwork;
  label: string;
  url: string | null;
};

export type ResolvedHeaderUtilityBar = {
  enabled: boolean;
  messages: string[];
};

export type ResolvedShopHeader = {
  /** Sesión de usuario derivada en servidor; `true` muestra "Mi cuenta". */
  hasSession?: boolean;
  logo: ResolvedImage;
  logoAlt: string;
  menu: ResolvedMenuLink[];
  promo: ResolvedHeaderPromo | null;
  utilityBar: ResolvedHeaderUtilityBar;
  categories: {
    visible: boolean;
    items: ResolvedHeaderCategory[];
  };
};

export type ResolvedFooterPaymentMethod = {
  code: string;
  name: string;
};

export type ResolvedShopFooter = {
  logo: ResolvedImage;
  description: string;
  groups: ResolvedFooterGroup[];
  socials: ResolvedFooterSocial[];
  copyright: string;
  paymentMethods: ResolvedFooterPaymentMethod[];
};

export type HomeViewWarning = {
  code:
    | "DESTINATION_BROKEN"
    | "PRODUCT_HIDDEN"
    | "PROMOTIONS_ERROR"
    | "PRICE_ERROR"
    | "DESTINATIONS_ERROR";
  path: string;
};

export type ResolvedCategoryTile = {
  id: string;
  label: string;
  href: string;
  /** Arte real de portada de un producto de la categoría; `null` usa ícono del set. */
  imageSrc: string | null;
  imageAlt: string;
  productCount: number;
  /** Ícono del set cuando no hay arte (los tiles no quedan vacíos). */
  icon: CategoryIconId;
};

export type ResolvedHeroGameTile = {
  id: string;
  name: string;
  href: string;
  imageSrc: string;
  imageAlt: string;
};

export type ResolvedHomeFacts = {
  /** Minutos tras los cuales se alerta un pedido manual sin entregar (`store_settings`). */
  manualAlertMinutes: number | null;
  supportWhatsapp: string | null;
  supportEmail: string | null;
};

export type HomeViewData = {
  /** Versión publicada leída; `null` cuando se usó el fallback por defecto. */
  sourceVersion: number | null;
  currentYear: number;
  sections: ResolvedHomeSection[];
  categories?: ResolvedCategoryTile[];
  heroGames?: ResolvedHeroGameTile[];
  facts?: ResolvedHomeFacts;
  chrome: {
    header: ResolvedShopHeader;
    footer: ResolvedShopFooter;
  };
  warnings: HomeViewWarning[];
};
