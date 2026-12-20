/** Tipos de mocks tipados para la Home estática (shop-home). */

export type Badge =
  | "top-ventas"
  | "popular"
  | "nuevo"
  | "oferta"
  | "mas-vendido";

export type StockStatus = "en-stock" | "agotado";

/** Plataforma de entrega / consumo del producto digital. */
export type ProductPlatform =
  | "digital"
  | "mobile"
  | "pc"
  | "console"
  | "streaming";

/** Moneda de venta del contrato Catálogo (spec/catalogo): VES retirada. */
export type StoreCurrency = "BOB" | "USD";

/**
 * Precio display con la forma de `ResolvedUnitPrice` (amount string decimal + currency).
 * El front solo lo muestra; la resolución por rol/moneda vive en el servidor.
 */
export type Price = {
  amount: string;
  kind: "fijo" | "desde";
  currency: StoreCurrency;
};

/** Tarjeta de catálogo leída de BD (sin importe: el precio entra por PriceSlot dinámico). */
export type CatalogCardProduct = {
  id: string;
  slug: string;
  name: string;
  /** Extracto de `products.description`; null si el producto no tiene. */
  description: string | null;
  categoryName: string | null;
  categorySlug: string | null;
  imageSrc: string;
  imageAlt: string;
  imageWidth: number;
  imageHeight: number;
  isAvailable: boolean;
  /** Variantes habilitadas; el PriceSlot resuelve el "desde" sobre estas. */
  variantIds: string[];
};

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

export type HeaderCategory = {
  id: string;
  label: string;
  href: string;
  /** Ícono del set CategoryIcon ya usado en ProductCard/FeatureCard. */
  icon: CategoryIconId;
  /** Línea corta bajo el label en el panel de categorías. */
  description: string;
};

/** Franja promocional bajo el header. Si `active` es false, PromoBanner no renderiza. */
export type HeaderPromo = {
  id: string;
  message: string;
  href: string;
  ctaLabel: string;
  icon: CategoryIconId;
  active: boolean;
};

export type Product = {
  id: string;
  name: string;
  description: string;
  category: string;
  categoryIcon: CategoryIconId;
  imageSrc: string;
  imageAlt: string;
  imageWidth: number;
  imageHeight: number;
  badge: Badge | null;
  price: Price;
  stock: StockStatus;
  platform: ProductPlatform;
  /** Ventas mock (entero ≥ 0) — orden "más vendidos". */
  soldCount: number;
};

export type Slide = {
  id: string;
  imageSrc: string;
  imageAlt: string;
  href: string;
  imageWidth: number;
  imageHeight: number;
};

export type Feature = {
  id: string;
  title: string;
  description: string;
  icon: CategoryIconId;
};

export type FooterLink = {
  label: string;
  href: string;
};

export type FooterLinkGroup = {
  title: string;
  links: FooterLink[];
};

export type PaymentMethod = {
  id: string;
  name: string;
  imageSrc: string;
  imageAlt: string;
  imageWidth: number;
  imageHeight: number;
};

export type ShopHomeMocks = {
  cartCount: number;
  currencyLabel: StoreCurrency;
  /** Saldo de billetera en centavos de Bs. Misma cifra que `accountMocks.user.saldoCentavos`. */
  walletBalanceCentavos: number;
  categories: HeaderCategory[];
  /** Oferta activa del chrome; `null` o `active: false` → sin franja. */
  activePromo: HeaderPromo | null;
  slides: Slide[];
  /** Fixture de verificación: un solo slide → HeroCarousel oculta flechas/dots. */
  slidesSingle: Slide[];
  products: Product[];
  features: Feature[];
  paymentMethods: PaymentMethod[];
  footerGroups: FooterLinkGroup[];
  footerDescription: string;
  copyright: string;
};
