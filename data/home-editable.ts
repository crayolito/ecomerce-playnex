import { shopHomeMocks } from "./shop-home";
import type {
  CategoryIconId,
  HomeContent,
  HomePageSlug,
  PaymentMethodItem,
} from "./home-editable.types";

export const HOME_PAGE_SLUG: HomePageSlug = "home";
export const HOME_SCHEMA_VERSION = 1 as const;

/** Rutas fijas permitidas para `Destination { type: "page" }`. */
export const PAGE_FIXED_MAP: Readonly<Record<string, string>> = {
  home: "/",
  catalogo: "/catalogo",
  soporte: "/soporte",
  carrito: "/carrito",
  login: "/login",
  cuenta: "/cuenta",
};

/**
 * Allowlist de assets locales: el logo de marca y SVGs de `/placeholders`.
 * `isAllowedAssetPath` valida el patrón sin `..` ni subdirectorios.
 */
export const ASSET_ALLOWLIST = [
  "/brand/logo.jpeg",
  "/placeholders/*.svg",
] as const;

const PLACEHOLDER_ASSET_RE = /^\/placeholders\/[a-z0-9]+(?:-[a-z0-9]+)*\.svg$/;

export function isAllowedAssetPath(path: string): boolean {
  if (path === "/brand/logo.jpeg") return true;
  return PLACEHOLDER_ASSET_RE.test(path);
}

/** Límites cerrados del contrato (spec §D12). */
export const HOME_LIMITS = {
  maxSlides: 8,
  minSlides: 0,
  minDurationMs: 2000,
  maxDurationMs: 15000,
  maxCategories: 8,
  maxMenuLinks: 6,
  maxUtilityMessages: 5,
  maxPromoItems: 12,
  minFeatures: 1,
  maxFeatures: 6,
  maxFooterGroups: 6,
  maxFooterLinksPerGroup: 8,
  maxFooterSocials: 6,
  maxTitle: 80,
  maxSubtitle: 160,
  maxLabel: 60,
  maxDescription: 240,
  maxRibbon: 40,
  maxCopyright: 160,
  maxAlt: 160,
  maxUrl: 500,
  minImageDimension: 1,
  maxImageDimension: 10000,
  maxContentBytes: 256 * 1024,
} as const;

export const CATEGORY_ICON_IDS = [
  "gift",
  "game",
  "phone",
  "stream",
  "movie",
  "music",
  "wallet",
  "software",
  "shield",
  "license",
  "cloud",
  "ticket",
  "book",
  "support",
] as const satisfies readonly CategoryIconId[];

export const FOOTER_SOCIAL_NETWORKS = [
  "instagram",
  "x",
  "youtube",
  "facebook",
  "tiktok",
] as const;

/** Ítems read-only derivados de los métodos actuales del mock (sin precios). */
export const PAYMENT_METHOD_ITEMS: readonly PaymentMethodItem[] = Object.freeze(
  shopHomeMocks.paymentMethods.map((method) =>
    Object.freeze({
      id: method.id,
      name: method.name,
      imageSrc: method.imageSrc,
      imageAlt: method.imageAlt,
      imageWidth: method.imageWidth,
      imageHeight: method.imageHeight,
    }),
  ),
);

const DEFAULT_FEATURES = shopHomeMocks.features.slice(0, HOME_LIMITS.maxFeatures);

/**
 * Mínimo seguro sin IDs de catálogo: se usa cuando no hay versión publicada o
 * cuando falla la lectura de la BD (el sitio no se cae por su chrome).
 */
export const DEFAULT_HOME_CONTENT: HomeContent = {
  schemaVersion: 1,
  sections: [
    {
      type: "hero",
      visible: true,
      autoplay: true,
      slides: [
        {
          id: "default-slide-1",
          image: { kind: "asset", path: "/placeholders/slide-gift.svg" },
          alt: "Promoción de gift cards digitales PlaynexStore",
          destination: { type: "none" },
          durationMs: 6000,
          active: true,
        },
      ],
    },
    {
      type: "promotions",
      visible: true,
      title: "Ofertas destacadas",
      subtitle:
        "Gift cards, suscripciones, recargas y más — entrega digital.",
      items: [],
    },
    {
      type: "why_us",
      visible: true,
      title: "Por qué elegirnos",
      subtitle:
        "Seguridad, métodos locales y soporte cuando lo necesitas.",
      features: DEFAULT_FEATURES.map((feature) => ({
        id: `default-${feature.id}`,
        icon: feature.icon,
        title: feature.title,
        description: feature.description,
      })),
    },
    {
      type: "payments",
      visible: true,
      label: "Métodos de pago",
    },
  ],
  chrome: {
    header: {
      logo: null,
      logoAlt: "PlaynexStore",
      menu: [
        {
          id: "default-menu-catalogo",
          label: "Catálogo",
          destination: { type: "page", page: "catalogo" },
        },
        {
          id: "default-menu-soporte",
          label: "Soporte",
          destination: { type: "page", page: "soporte" },
        },
      ],
      promo: null,
      utilityBar: {
        enabled: false,
        messages: [],
      },
      categories: {
        visible: false,
        items: [],
      },
    },
    footer: {
      description: shopHomeMocks.footerDescription,
      groups: [
        {
          title: "Tienda",
          links: [
            {
              label: "Catálogo",
              destination: { type: "page", page: "catalogo" },
            },
            {
              label: "Soporte",
              destination: { type: "page", page: "soporte" },
            },
          ],
        },
        {
          title: "Cuenta",
          links: [
            {
              label: "Iniciar sesión",
              destination: { type: "page", page: "login" },
            },
            {
              label: "Mi cuenta",
              destination: { type: "page", page: "cuenta" },
            },
          ],
        },
      ],
      socials: [],
      copyrightText: "© {year} PlaynexStore. Todos los derechos reservados.",
    },
  },
};
