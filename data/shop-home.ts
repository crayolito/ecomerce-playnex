import type { ShopHomeMocks } from "./shop-home.types";

/**
 * Fuente única de mocks para la Home.
 * Estados obligatorios:
 * - products incluye al menos un `agotado`
 * - cartCount = 0 (header sin badge)
 * - slidesSingle.length === 1 (carrusel sin flechas/dots)
 */
export const shopHomeMocks: ShopHomeMocks = {
  cartCount: 0,
  currencyLabel: "USD",
  categories: [
    { id: "gift-cards", label: "Gift Cards", href: "#" },
    { id: "streaming", label: "Streaming", href: "#" },
    { id: "recargas", label: "Recargas", href: "#" },
    { id: "gaming", label: "Gaming", href: "#" },
  ],
  slides: [
    {
      id: "slide-1",
      imageSrc: "/placeholders/slide-gift.svg",
      imageAlt: "Promoción de gift cards digitales PlayNexStore",
      href: "#",
      imageWidth: 1200,
      imageHeight: 480,
    },
    {
      id: "slide-2",
      imageSrc: "/placeholders/slide-stream.svg",
      imageAlt: "Ofertas en suscripciones de streaming",
      href: "#",
      imageWidth: 1200,
      imageHeight: 480,
    },
    {
      id: "slide-3",
      imageSrc: "/placeholders/slide-mobile.svg",
      imageAlt: "Recargas móviles con entrega inmediata",
      href: "#",
      imageWidth: 1200,
      imageHeight: 480,
    },
  ],
  slidesSingle: [
    {
      id: "slide-solo",
      imageSrc: "/placeholders/slide-gift.svg",
      imageAlt: "Banner único de verificación del carrusel",
      href: "#",
      imageWidth: 1200,
      imageHeight: 480,
    },
  ],
  products: [
    {
      id: "prod-gift",
      name: "Gift Card Digital",
      description: "Código digital para tiendas online y entretenimiento.",
      category: "Gift Cards",
      categoryIcon: "gift",
      imageSrc: "/placeholders/product-gift.svg",
      imageAlt: "Ilustración de gift card digital",
      imageWidth: 400,
      imageHeight: 300,
      badge: "top-ventas",
      price: { amountCents: 2500, kind: "desde", currency: "USD" },
      stock: "en-stock",
    },
    {
      id: "prod-stream",
      name: "Suscripción Streaming",
      description: "Planes mensuales de contenido bajo demanda.",
      category: "Streaming",
      categoryIcon: "stream",
      imageSrc: "/placeholders/product-stream.svg",
      imageAlt: "Ilustración de suscripción streaming",
      imageWidth: 400,
      imageHeight: 300,
      badge: "popular",
      price: { amountCents: 999, kind: "desde", currency: "USD" },
      stock: "en-stock",
    },
    {
      id: "prod-mobile",
      name: "Recarga Móvil",
      description: "Saldo prepago para operadores locales.",
      category: "Recargas",
      categoryIcon: "phone",
      imageSrc: "/placeholders/product-mobile.svg",
      imageAlt: "Ilustración de recarga móvil",
      imageWidth: 400,
      imageHeight: 300,
      badge: "oferta",
      price: { amountCents: 500, kind: "desde", currency: "USD" },
      stock: "en-stock",
    },
    {
      id: "prod-game",
      name: "Crédito Gaming",
      description: "Saldo para plataformas y juegos digitales.",
      category: "Gaming",
      categoryIcon: "game",
      imageSrc: "/placeholders/product-game.svg",
      imageAlt: "Ilustración de crédito gaming",
      imageWidth: 400,
      imageHeight: 300,
      badge: "nuevo",
      price: { amountCents: 1500, kind: "fijo", currency: "USD" },
      stock: "en-stock",
    },
    {
      id: "prod-wallet",
      name: "Billetera Digital",
      description: "Carga de saldo en billeteras electrónicas.",
      category: "Billeteras",
      categoryIcon: "wallet",
      imageSrc: "/placeholders/product-wallet.svg",
      imageAlt: "Ilustración de billetera digital",
      imageWidth: 400,
      imageHeight: 300,
      badge: "mas-vendido",
      price: { amountCents: 2000, kind: "desde", currency: "USD" },
      stock: "en-stock",
    },
    {
      id: "prod-vpn",
      name: "Licencia Soft Privacidad",
      description: "Acceso digital a herramientas de privacidad online.",
      category: "Software",
      categoryIcon: "shield",
      imageSrc: "/placeholders/product-shield.svg",
      imageAlt: "Ilustración de licencia de software de privacidad",
      imageWidth: 400,
      imageHeight: 300,
      badge: null,
      price: { amountCents: 1299, kind: "fijo", currency: "USD" },
      stock: "agotado",
    },
  ],
  features: [
    {
      id: "feat-security",
      title: "Códigos seguros",
      description:
        "Entrega digital protegida y códigos verificados antes de activarse.",
      icon: "shield",
    },
    {
      id: "feat-qr",
      title: "Pago QR local",
      description:
        "Pagá con métodos locales visibles en tienda, sin pasos confusos.",
      icon: "wallet",
    },
    {
      id: "feat-support",
      title: "Soporte cercano",
      description:
        "Ayuda rápida por canal oficial cuando un código o recarga falla.",
      icon: "phone",
    },
  ],
  paymentMethods: [
    {
      id: "pay-transfer",
      name: "Transferencia",
      imageSrc: "/placeholders/pay-transfer.svg",
      imageAlt: "Logo visual de transferencia bancaria",
      imageWidth: 96,
      imageHeight: 40,
    },
    {
      id: "pay-qr",
      name: "Pago QR",
      imageSrc: "/placeholders/pay-qr.svg",
      imageAlt: "Logo visual de pago QR",
      imageWidth: 96,
      imageHeight: 40,
    },
    {
      id: "pay-card",
      name: "Tarjeta",
      imageSrc: "/placeholders/pay-card.svg",
      imageAlt: "Logo visual de tarjeta",
      imageWidth: 96,
      imageHeight: 40,
    },
    {
      id: "pay-wallet",
      name: "Billetera",
      imageSrc: "/placeholders/pay-wallet.svg",
      imageAlt: "Logo visual de billetera digital",
      imageWidth: 96,
      imageHeight: 40,
    },
  ],
  footerGroups: [
    {
      title: "Tienda",
      links: [
        { label: "Catálogo", href: "#" },
        { label: "Ofertas", href: "#" },
        { label: "Cómo comprar", href: "#" },
      ],
    },
    {
      title: "Cuenta",
      links: [
        { label: "Iniciar sesión", href: "#" },
        { label: "Mis pedidos", href: "#" },
        { label: "Soporte", href: "#" },
      ],
    },
    {
      title: "Legal",
      links: [
        { label: "Términos", href: "#" },
        { label: "Privacidad", href: "#" },
        { label: "Reembolsos", href: "#" },
      ],
    },
  ],
  footerDescription:
    "PlayNexStore — productos digitales genéricos para clientes y revendedores.",
  copyright: "© 2026 PlayNexStore. Todos los derechos reservados.",
};
