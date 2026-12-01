import type {
  AccountGiftcard,
  AccountMocks,
  AccountOrder,
  AccountSupportTicket,
} from "./account.types";

/** Mock lleno — Órdenes. */
export const ACCOUNT_ORDERS_WITH_DATA: AccountOrder[] = [
  {
    id: "ord-001",
    producto: "Netflix Premium",
    tipo: "suscripcion_digital",
    fechaInicio: "2026-10-12",
    fechaCorte: "2026-12-12",
    estado: "activa",
    logoUrl: "/placeholders/product-stream.svg",
  },
  {
    id: "ord-002",
    producto: "Steam Wallet",
    tipo: "recarga",
    fechaInicio: "2026-11-02",
    fechaCorte: null,
    estado: "completada",
    logoUrl: "/placeholders/product-game.svg",
  },
  {
    id: "ord-003",
    producto: "Xbox Gift Card",
    tipo: "giftcard",
    fechaInicio: "2026-09-18",
    fechaCorte: null,
    estado: "completada",
    logoUrl: "/placeholders/product-gift.svg",
  },
  {
    id: "ord-004",
    producto: "Spotify Familiar",
    tipo: "suscripcion_digital",
    fechaInicio: "2026-08-01",
    fechaCorte: null,
    estado: "cancelada",
    logoUrl: "/placeholders/product-stream.svg",
  },
];

/** Mock vacío — Órdenes (para revisar empty state). */
export const ACCOUNT_ORDERS_EMPTY: AccountOrder[] = [];

/**
 * Alterná aquí para revisar empty vs con datos (sin toggle UI).
 * `ACCOUNT_ORDERS_WITH_DATA` | `ACCOUNT_ORDERS_EMPTY`
 */
export const MOCK_ORDERS: AccountOrder[] = ACCOUNT_ORDERS_WITH_DATA;

/** Mock lleno — Giftcards. */
export const ACCOUNT_GIFTCARDS_WITH_DATA: AccountGiftcard[] = [
  {
    id: "gc-001",
    producto: "Xbox Gift Card",
    logoUrl: "/placeholders/product-gift.svg",
    denominacionCentavos: 1_000,
    fechaCompra: "2026-09-18",
    estado: "activa",
    codigo: "XB-9K4M-2PLQ-7HNW",
    esJuego: true,
  },
  {
    id: "gc-002",
    producto: "PlayStation Store",
    logoUrl: "/placeholders/product-game.svg",
    denominacionCentavos: 2_500,
    fechaCompra: "2026-10-05",
    estado: "activa",
    codigo: "PS-4T8R-1VCM-9XQD",
    esJuego: true,
  },
  {
    id: "gc-003",
    producto: "Google Play",
    logoUrl: "/placeholders/product-mobile.svg",
    denominacionCentavos: 1_500,
    fechaCompra: "2026-08-22",
    estado: "usada",
    codigo: "GP-2M7N-8KLA-5BTR",
    esJuego: false,
  },
  {
    id: "gc-004",
    producto: "Nintendo eShop",
    logoUrl: "/placeholders/product-game.svg",
    denominacionCentavos: 2_000,
    fechaCompra: "2026-11-11",
    estado: "activa",
    codigo: "NS-6HJ2-3QWE-0PLM",
    esJuego: true,
  },
];

/** Mock vacío — Giftcards. */
export const ACCOUNT_GIFTCARDS_EMPTY: AccountGiftcard[] = [];

/**
 * Alterná aquí para revisar empty vs con datos.
 * `ACCOUNT_GIFTCARDS_WITH_DATA` | `ACCOUNT_GIFTCARDS_EMPTY`
 */
export const MOCK_GIFTCARDS: AccountGiftcard[] = ACCOUNT_GIFTCARDS_WITH_DATA;

/** Mock lleno — tickets de soporte. */
export const ACCOUNT_SUPPORT_TICKETS_WITH_DATA: AccountSupportTicket[] = [
  {
    id: "TK-1042",
    producto: "Netflix Premium",
    tipo: "acceso_fallido",
    estado: "abierto",
    fecha: "2026-11-28",
  },
  {
    id: "TK-1038",
    producto: "Xbox Gift Card",
    tipo: "credenciales_incorrectas",
    estado: "en_revision",
    fecha: "2026-11-20",
  },
  {
    id: "TK-1021",
    producto: "Steam Wallet",
    tipo: "cuenta_caida",
    estado: "resuelto",
    fecha: "2026-10-14",
  },
  {
    id: "TK-1015",
    producto: "Spotify Familiar",
    tipo: "otro",
    estado: "resuelto",
    fecha: "2026-09-30",
  },
  {
    id: "TK-1009",
    producto: "PlayStation Store",
    tipo: "acceso_fallido",
    estado: "en_revision",
    fecha: "2026-09-12",
  },
];

/** Mock vacío — tickets. */
export const ACCOUNT_SUPPORT_TICKETS_EMPTY: AccountSupportTicket[] = [];

/**
 * Alterná aquí para revisar empty vs con datos en Soporte.
 * `ACCOUNT_SUPPORT_TICKETS_WITH_DATA` | `ACCOUNT_SUPPORT_TICKETS_EMPTY`
 */
export const MOCK_SUPPORT_TICKETS: AccountSupportTicket[] =
  ACCOUNT_SUPPORT_TICKETS_WITH_DATA;

/**
 * Mock del panel de cuenta.
 * `user.rol` alimenta el badge del sidebar y el copy de bienvenida en Resumen.
 */
export const accountMocks: AccountMocks = {
  user: {
    nombre: "Alex Rivera",
    rol: "revendedor",
    /** Sin foto propia → michi (pool en public/michis). */
    avatarUrl: "/michis/michi3.jpg",
    saldoCentavos: 125_500,
    email: "alex@ejemplo.com",
    telefono: "71234567",
    twoFactorEnabled: false,
    accountVerified: true,
  },
  summary: {
    subtitle:
      "Tu centro de control. Gestiona tus compras y tu saldo.",
    catalogCtaLabel: "Explorar catálogo →",
    catalogCtaHref: "/catalogo",
    ordersCount: MOCK_ORDERS.length,
    quickAccess: [
      {
        id: "recargas",
        label: "Recargas",
        href: "/cuenta/billetera",
        icon: "phone",
      },
      {
        id: "giftcards",
        label: "Gift Cards",
        href: "/cuenta/giftcards",
        icon: "gift",
      },
      {
        id: "billetera",
        label: "Billetera",
        href: "/cuenta/billetera",
        icon: "wallet",
      },
      {
        id: "ordenes",
        label: "Órdenes",
        href: "/cuenta/ordenes",
        icon: "stream",
      },
      {
        id: "seguridad",
        label: "Seguridad",
        href: "/cuenta/ajustes",
        icon: "shield",
      },
    ],
    activityEmptyTitle: "Sin actividad reciente",
    activityEmptyBody:
      "Cuando realices una compra o un movimiento, aparecerá aquí.",
  },
  orders: MOCK_ORDERS,
  giftcards: MOCK_GIFTCARDS,
  wallet: {
    denominationsCentavos: [5_000, 10_000, 25_000, 50_000, 100_000],
    /** Mock: 1 USDT = Bs 7.00 → 700 centavos de Bs. */
    usdtBsCentavos: 700,
    movementsEmptyTitle: "Sin movimientos todavía",
    movementsEmptyBody:
      "Cuando recargues o uses tu saldo, verás el historial aquí.",
  },
  support: {
    garantiasActivas: 2,
    tickets: MOCK_SUPPORT_TICKETS,
    coverage: [
      {
        id: "cov-acceso",
        title: "Acceso fallido",
        body: "Si el código o la cuenta no abre, abrimos un ticket y lo revisamos contigo.",
        icon: "shield",
      },
      {
        id: "cov-credenciales",
        title: "Credenciales incorrectas",
        body: "Te acompañamos a corregir usuario o clave cuando el entregable no coincide.",
        icon: "phone",
      },
      {
        id: "cov-tiempo",
        title: "Tiempo de respuesta",
        body: "Priorizamos tickets abiertos en horario de atención; te avisamos por el canal del ticket.",
        icon: "stream",
      },
      {
        id: "cov-alcance",
        title: "Alcance de cobertura",
        body: "Cubre productos digitales vendidos en la tienda. No incluye abusos ni cambios de cuenta ajenos.",
        icon: "wallet",
      },
    ],
  },
  settings: {
    countryCodeDefault: "+591",
    countryLabelDefault: "Bolivia",
    avatarPresets: [
      { id: "michi-1", label: "Michi 1", src: "/michis/michi1.jpg" },
      { id: "michi-2", label: "Michi 2", src: "/michis/michi2.jpg" },
      { id: "michi-3", label: "Michi 3", src: "/michis/michi3.jpg" },
      { id: "michi-4", label: "Michi 4", src: "/michis/michi4.jpg" },
      { id: "michi-5", label: "Michi 5", src: "/michis/michi5.jpg" },
      { id: "michi-6", label: "Michi 6", src: "/michis/michi6.jpg" },
      { id: "michi-7", label: "Michi 7", src: "/michis/michi7.jpg" },
      { id: "michi-8", label: "Michi 8", src: "/michis/michi8.jpg" },
      { id: "michi-9", label: "Michi 9", src: "/michis/michi9.jpg" },
      { id: "michi-10", label: "Michi 10", src: "/michis/michi10.jpg" },
    ],
  },
};

export function roleLabel(rol: AccountMocks["user"]["rol"]): string {
  return rol === "revendedor" ? "Revendedor" : "Cliente";
}
