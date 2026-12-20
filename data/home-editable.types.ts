/**
 * Contrato público del contenido editable del home (specs/home-editable,
 * schemaVersion 1). JSON puro, sin importes ni datos de presentación variables
 * por request (moneda/sesión): eso lo resuelve el render server-side.
 */

export type CategoryIconId =
  | "gift"
  | "game"
  | "phone"
  | "stream"
  | "movie"
  | "music"
  | "wallet"
  | "software"
  | "shield"
  | "license"
  | "cloud"
  | "ticket"
  | "book"
  | "support";

export type FooterSocialNetwork =
  | "instagram"
  | "x"
  | "youtube"
  | "facebook"
  | "tiktok";

export type ImageSource =
  | { kind: "asset"; path: string }
  | {
      kind: "cloudinary";
      publicId: string;
      version: number | null;
      format: "jpg" | "png" | "webp";
      width: number;
      height: number;
    }
  | { kind: "external"; url: string; width: number; height: number };

export type Destination =
  | { type: "none" }
  | { type: "product"; productId: string }
  | { type: "category"; categoryId: string }
  | { type: "page"; page: string }
  | { type: "url"; url: string };

export type MenuLink = {
  id: string;
  label: string;
  destination: Destination;
};

export type HeaderPromo = {
  message: string;
  ctaLabel: string;
  destination: Destination;
  icon: CategoryIconId;
  active: boolean;
};

export type HeroSlide = {
  id: string;
  image: ImageSource;
  alt: string;
  destination: Destination;
  durationMs: number;
  active: boolean;
};

export type PromoItem = {
  id: string;
  productId: string;
  ribbon: string | null;
};

export type Feature = {
  id: string;
  icon: CategoryIconId;
  title: string;
  description: string;
};

export type FooterLink = {
  label: string;
  destination: Destination;
};

export type FooterGroup = {
  title: string;
  links: FooterLink[];
};

export type FooterSocial = {
  network: FooterSocialNetwork;
  label: string;
  url: string | null;
};

export type HomeHeaderCategory = {
  categoryId: string;
  icon: CategoryIconId;
  description: string;
};

export type HomeSection =
  | {
      type: "hero";
      visible: boolean;
      autoplay: boolean;
      slides: HeroSlide[];
    }
  | {
      type: "promotions";
      visible: boolean;
      title: string;
      subtitle: string;
      items: PromoItem[];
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
    };

/** Barra utility delgada encima del header; apagada por defecto. */
export type HeaderUtilityBar = {
  enabled: boolean;
  messages: string[];
};

export type HomeContent = {
  schemaVersion: 1;
  sections: HomeSection[];
  chrome: {
    header: {
      logo: ImageSource | null;
      logoAlt: string;
      menu: MenuLink[];
      promo: HeaderPromo | null;
      utilityBar: HeaderUtilityBar;
      categories: {
        visible: boolean;
        items: HomeHeaderCategory[];
      };
    };
    footer: {
      description: string;
      groups: FooterGroup[];
      socials: FooterSocial[];
      copyrightText: string;
    };
  };
};

/** Ítem de métodos de pago read-only: el editor solo show/hide/order y label. */
export type PaymentMethodItem = {
  id: string;
  name: string;
  imageSrc: string;
  imageAlt: string;
  imageWidth: number;
  imageHeight: number;
};

export type HomePublishedContent = {
  version: number;
  content: HomeContent;
  publishedAt: string;
};

export type HomePageSlug = "home";
