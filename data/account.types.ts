/** Tipos mock del panel de cuenta (cliente | revendedor). */

export type AccountRole = "cliente" | "revendedor";

export type AccountUser = {
  nombre: string;
  rol: AccountRole;
  avatarUrl: string | null;
  /** Saldo en centavos de Bs — nunca float como fuente de verdad. */
  saldoCentavos: number;
  email: string;
  telefono: string;
  twoFactorEnabled: boolean;
  accountVerified: boolean;
};

export type AccountQuickAccessId =
  | "recargas"
  | "giftcards"
  | "billetera"
  | "ordenes"
  | "seguridad";

export type AccountQuickAccess = {
  id: AccountQuickAccessId;
  label: string;
  href: string;
  /** Ícono del set CategoryIcon ya usado en la tienda. */
  icon: "phone" | "gift" | "wallet" | "stream" | "shield";
};

export type AccountSummaryMocks = {
  subtitle: string;
  catalogCtaLabel: string;
  catalogCtaHref: string;
  ordersCount: number;
  quickAccess: AccountQuickAccess[];
  activityEmptyTitle: string;
  activityEmptyBody: string;
};

/** Tipo comercial de la orden (badge). */
export type AccountOrderTipo =
  | "suscripcion_digital"
  | "recarga"
  | "giftcard";

/** Estado visible en listado / tabs. */
export type AccountOrderEstado = "activa" | "completada" | "cancelada";

export type AccountOrder = {
  id: string;
  producto: string;
  tipo: AccountOrderTipo;
  /** ISO date (YYYY-MM-DD). */
  fechaInicio: string;
  /** Solo para suscripción digital. */
  fechaCorte?: string | null;
  estado: AccountOrderEstado;
  logoUrl: string;
};

export type AccountGiftcardEstado = "activa" | "usada";

export type AccountGiftcard = {
  id: string;
  producto: string;
  logoUrl: string;
  /** Valor facial en centavos USD (display $X.XX). */
  denominacionCentavos: number;
  /** ISO date (YYYY-MM-DD). */
  fechaCompra: string;
  estado: AccountGiftcardEstado;
  codigo: string;
  /** Cuenta para el stat "Juegos". */
  esJuego: boolean;
};

export type AccountWalletMocks = {
  /** Chips de recarga en centavos de Bs. */
  denominationsCentavos: number[];
  /**
   * Cuántos centavos de Bs equivalen a 1 USDT (mock de display).
   * Solo para el toggle Bs ⇄ USDT — no es tipo de cambio real.
   */
  usdtBsCentavos: number;
  movementsEmptyTitle: string;
  movementsEmptyBody: string;
};

export type AccountSupportTicketTipo =
  | "cuenta_caida"
  | "credenciales_incorrectas"
  | "acceso_fallido"
  | "otro";

export type AccountSupportTicketEstado =
  | "abierto"
  | "en_revision"
  | "resuelto";

export type AccountSupportTicket = {
  id: string;
  producto: string;
  tipo: AccountSupportTicketTipo;
  estado: AccountSupportTicketEstado;
  /** ISO date (YYYY-MM-DD). */
  fecha: string;
};

export type AccountCoverageItem = {
  id: string;
  title: string;
  body: string;
  icon: "shield" | "phone" | "stream" | "wallet";
};

export type AccountSupportMocks = {
  tickets: AccountSupportTicket[];
  coverage: AccountCoverageItem[];
  /** Contador mock independiente de la lista (puede incluir garantías sin ticket). */
  garantiasActivas: number;
};

export type AccountAvatarPreset = {
  id: string;
  label: string;
  /** Path público del JPG (círculo, sin estirar — object-cover). */
  src: string;
};

export type AccountSettingsMocks = {
  avatarPresets: AccountAvatarPreset[];
  countryCodeDefault: string;
  countryLabelDefault: string;
};

export type AccountMocks = {
  user: AccountUser;
  summary: AccountSummaryMocks;
  orders: AccountOrder[];
  giftcards: AccountGiftcard[];
  wallet: AccountWalletMocks;
  support: AccountSupportMocks;
  settings: AccountSettingsMocks;
};
