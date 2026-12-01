/** Tipos mock del panel administrativo. */

import type {
  AccountRole,
  AccountSupportTicketEstado,
  AccountSupportTicketTipo,
} from "./account.types";

export type AdminTheme = "dark";

export type AdminRole = "admin" | null;

export type AdminUser = {
  nombre: string;
  email: string;
  role: "admin";
  permissions: string[];
};

export type AdminProductEstado = "activo" | "borrador" | "agotado";

export type AdminProductRow = {
  id: string;
  name: string;
  category: string;
  imageSrc: string;
  imageAlt: string;
  variantCount: number;
  /** Menor precioCentavos entre variantes del catálogo. */
  precioBaseCentavos: number;
  estado: AdminProductEstado;
  /** Proveedor asociado; null = sin asignar. */
  supplierId: string | null;
};

export type AdminOrderEstado =
  | "pendiente"
  | "pagado"
  | "entregado"
  | "cancelado";

export type AdminOrderRow = {
  id: string;
  clienteNombre: string;
  clienteEmail: string;
  productoNombre: string;
  productId: string;
  /** Total en centavos USD. */
  totalCentavos: number;
  estado: AdminOrderEstado;
  /** ISO date YYYY-MM-DD. */
  fecha: string;
};

export type AdminCustomerRow = {
  id: string;
  nombre: string;
  email: string;
  rol: AccountRole;
  /** ISO date YYYY-MM-DD. */
  fechaRegistro: string;
  /** Total gastado en centavos USD. */
  totalGastadoCentavos: number;
};

export type AdminInventoryRow = {
  id: string;
  productId: string;
  productName: string;
  variantId: string;
  variantName: string;
  codigosDisponibles: number;
  codigosUsados: number;
};

export type AdminDeliveryType = "manual" | "automatico";

export type AdminManualDeliveryEstado = "pendiente" | "entregado";

/** Ítem de pedido en cola de entrega manual. */
export type AdminManualDeliveryRow = {
  id: string;
  orderId: string;
  orderNumero: string;
  clienteNombre: string;
  clienteEmail: string;
  productId: string;
  productoNombre: string;
  deliveryType: AdminDeliveryType;
  estado: AdminManualDeliveryEstado;
  /** ISO datetime con hora — necesario para umbral >12h. */
  purchasedAt: string;
};

export type AdminSupplierConnectionType = "api" | "manual";

export type AdminSupplierStatus =
  | "activo"
  | "inactivo"
  | "sin_configurar";

export type AdminSupplier = {
  id: string;
  name: string;
  connectionType: AdminSupplierConnectionType;
  status: AdminSupplierStatus;
  /** Solo con sentido si connectionType === "api"; si no, null. */
  lastSyncAt: string | null;
};

export type AdminSupportMessageAuthor = "cliente" | "admin";

export type AdminSupportMessage = {
  id: string;
  author: AdminSupportMessageAuthor;
  body: string;
  /** ISO datetime. */
  sentAt: string;
};

/** Extensión admin de un ticket de cuenta (mismo id). */
export type AdminSupportTicketRow = {
  id: string;
  clienteEmail: string;
  producto: string;
  tipo: AccountSupportTicketTipo;
  estado: AccountSupportTicketEstado;
  /** ISO date YYYY-MM-DD. */
  fecha: string;
  descripcion: string;
  messages: AdminSupportMessage[];
};

export type AdminDashboardMocks = {
  /** Fecha fija del “día” para ventas — no usar new Date() en runtime. */
  asOfDate: string;
  /** “Ahora” fijo para calcular espera de entregas (ISO datetime UTC). */
  asOfDateTime: string;
  ticketsAbiertos: number;
};

export type AdminMocks = {
  session: {
    user: AdminUser;
    theme: AdminTheme;
  };
  dashboard: AdminDashboardMocks;
  products: AdminProductRow[];
  orders: AdminOrderRow[];
  customers: AdminCustomerRow[];
  inventory: AdminInventoryRow[];
  manualDeliveries: AdminManualDeliveryRow[];
  suppliers: AdminSupplier[];
  supportTickets: AdminSupportTicketRow[];
};
