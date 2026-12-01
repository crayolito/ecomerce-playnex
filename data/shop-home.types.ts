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

/** Precio en centavos enteros — nunca float como fuente de verdad. */
export type Price = {
  amountCents: number;
  kind: "fijo" | "desde";
  currency: "USD" | "VES";
};

export type CategoryIconId =
  | "gift"
  | "stream"
  | "phone"
  | "game"
  | "wallet"
  | "shield";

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
  currencyLabel: string;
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
