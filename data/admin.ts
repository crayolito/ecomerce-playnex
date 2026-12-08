import { accountMocks, MOCK_SUPPORT_TICKETS } from "./account";
import type {
  AdminCustomerRow,
  AdminInventoryRow,
  AdminManualDeliveryRow,
  AdminMocks,
  AdminOrderRow,
  AdminProductEstado,
  AdminProductRow,
  AdminSupplier,
  AdminSupportTicketRow,
} from "./admin.types";
import { productDetailMocks } from "./product-detail";

const AS_OF_DATE = "2026-12-01";
/** “Ahora” fijo para espera de entregas (UTC). */
const AS_OF_DATETIME = "2026-12-01T18:00:00.000Z";

const PRODUCT_ESTADOS: Record<string, AdminProductEstado> = {
  "prod-gift": "activo",
  "prod-gift-store": "activo",
  "prod-gift-games": "activo",
  "prod-gift-music": "borrador",
  "prod-gift-wallet": "activo",
  "prod-gift-mobile": "activo",
  "prod-gift-soft": "agotado",
  "prod-stream": "activo",
  "prod-stream-basic": "activo",
  "prod-stream-plus": "activo",
  "prod-stream-kids": "borrador",
  "prod-stream-sports": "activo",
  "prod-stream-music": "activo",
  "prod-stream-cinema": "agotado",
  "prod-gift-limited": "activo",
  "prod-gift-gaming": "activo",
  "prod-gift-console": "activo",
  "prod-gift-mobile-app": "borrador",
  "prod-stream-family": "activo",
  "prod-mobile": "activo",
  "prod-mobile-xl": "activo",
  "prod-mobile-data": "activo",
  "prod-mobile-intl": "agotado",
  "prod-game": "activo",
  "prod-game-pass": "activo",
  "prod-game-points": "activo",
  "prod-game-console-xl": "borrador",
  "prod-wallet": "activo",
  "prod-wallet-express": "activo",
};

/** Asignación mock producto → proveedor (null = sin configurar). */
const PRODUCT_SUPPLIER: Record<string, string | null> = {
  "prod-gift": "sup-codes",
  "prod-gift-store": "sup-codes",
  "prod-gift-games": "sup-codes",
  "prod-gift-music": "sup-codes",
  "prod-gift-wallet": "sup-codes",
  "prod-gift-mobile": "sup-mobile",
  "prod-gift-soft": "sup-soft",
  "prod-stream": "sup-stream",
  "prod-stream-basic": "sup-stream",
  "prod-stream-plus": "sup-stream",
  "prod-stream-kids": "sup-stream",
  "prod-stream-sports": "sup-stream",
  "prod-stream-music": "sup-stream",
  "prod-stream-cinema": "sup-stream",
  "prod-stream-family": "sup-stream",
  "prod-gift-limited": "sup-codes",
  "prod-gift-gaming": "sup-codes",
  "prod-gift-console": "sup-codes",
  "prod-gift-mobile-app": "sup-mobile",
  "prod-mobile": "sup-mobile",
  "prod-mobile-xl": "sup-mobile",
  "prod-mobile-data": "sup-mobile",
  "prod-mobile-intl": null,
  "prod-game": "sup-games",
  "prod-game-pass": "sup-games",
  "prod-game-points": "sup-games",
  "prod-game-console-xl": "sup-games",
  "prod-wallet": "sup-wallet",
  "prod-wallet-express": "sup-wallet",
};

/** Fixture de display: el monto string ya viene con 2 decimales (shape del DTO resuelto). */
function amountStringToCents(amount: string): number {
  const [whole = "0", fraction = ""] = amount.split(".");
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
}

function buildProducts(): AdminProductRow[] {
  return productDetailMocks.products.map((product) => {
    const precios = product.variants.flatMap((v) =>
      v.price ? [amountStringToCents(v.price.amount)] : [],
    );
    const precioBaseCentavos =
      precios.length > 0 ? Math.min(...precios) : 0;
    return {
      id: product.id,
      name: product.name,
      category: product.category,
      imageSrc: product.tileSrc ?? product.imageSrc,
      imageAlt: product.tileAlt ?? product.imageAlt,
      variantCount: product.variants.length,
      precioBaseCentavos,
      estado: PRODUCT_ESTADOS[product.id] ?? "activo",
      supplierId:
        PRODUCT_SUPPLIER[product.id] !== undefined
          ? PRODUCT_SUPPLIER[product.id]
          : null,
    };
  });
}

function buildInventory(): AdminInventoryRow[] {
  const stockPattern = [24, 12, 8, 3, 0, 18, 5, 15, 2, 30];
  const usedPattern = [40, 22, 11, 9, 55, 7, 14, 6, 28, 4];
  const rows: AdminInventoryRow[] = [];
  let i = 0;

  for (const product of productDetailMocks.products.slice(0, 12)) {
    for (const variant of product.variants.slice(0, 2)) {
      const idx = i % stockPattern.length;
      rows.push({
        id: `inv-${product.id}-${variant.id}`,
        productId: product.id,
        productName: product.name,
        variantId: variant.id,
        variantName: variant.name,
        codigosDisponibles: stockPattern[idx] ?? 0,
        codigosUsados: usedPattern[idx] ?? 0,
      });
      i += 1;
    }
  }

  return rows;
}

const PRODUCTS = buildProducts();
const INVENTORY = buildInventory();

const ORDERS: AdminOrderRow[] = [
  {
    id: "ADM-1001",
    clienteNombre: "Alex Rivera",
    clienteEmail: "alex@ejemplo.com",
    productoNombre: "Gift Card Digital",
    productId: "prod-gift",
    totalCentavos: 2550,
    estado: "pendiente",
    fecha: AS_OF_DATE,
  },
  {
    id: "ADM-1002",
    clienteNombre: "María López",
    clienteEmail: "maria@ejemplo.com",
    productoNombre: "Suscripción Streaming",
    productId: "prod-stream",
    totalCentavos: 1299,
    estado: "pagado",
    fecha: AS_OF_DATE,
  },
  {
    id: "ADM-1003",
    clienteNombre: "Carlos Núñez",
    clienteEmail: "carlos@ejemplo.com",
    productoNombre: "Recarga Móvil",
    productId: "prod-mobile",
    totalCentavos: 1050,
    estado: "entregado",
    fecha: "2026-11-30",
  },
  {
    id: "ADM-1004",
    clienteNombre: "Sofía Vargas",
    clienteEmail: "sofia@ejemplo.com",
    productoNombre: "Gift Card Juegos",
    productId: "prod-gift-games",
    totalCentavos: 5050,
    estado: "pendiente",
    fecha: AS_OF_DATE,
  },
  {
    id: "ADM-1005",
    clienteNombre: "Diego Rojas",
    clienteEmail: "diego@ejemplo.com",
    productoNombre: "Puntos Gaming",
    productId: "prod-game-points",
    totalCentavos: 2599,
    estado: "cancelado",
    fecha: "2026-11-29",
  },
  {
    id: "ADM-1006",
    clienteNombre: "Lucía Méndez",
    clienteEmail: "lucia@ejemplo.com",
    productoNombre: "Billetera Express",
    productId: "prod-wallet-express",
    totalCentavos: 10050,
    estado: "pagado",
    fecha: "2026-11-28",
  },
  {
    id: "ADM-1007",
    clienteNombre: "Alex Rivera",
    clienteEmail: "alex@ejemplo.com",
    productoNombre: "Gift Card Tienda Online",
    productId: "prod-gift-store",
    totalCentavos: 2550,
    estado: "entregado",
    fecha: "2026-11-27",
  },
  {
    id: "ADM-1008",
    clienteNombre: "Ana Pérez",
    clienteEmail: "ana@ejemplo.com",
    productoNombre: "Streaming Plus",
    productId: "prod-stream-plus",
    totalCentavos: 1899,
    estado: "pendiente",
    fecha: "2026-11-26",
  },
  {
    id: "ADM-1009",
    clienteNombre: "Pedro Silva",
    clienteEmail: "pedro@ejemplo.com",
    productoNombre: "Game Pass",
    productId: "prod-game-pass",
    totalCentavos: 3999,
    estado: "pagado",
    fecha: AS_OF_DATE,
  },
  {
    id: "ADM-1010",
    clienteNombre: "Elena Castro",
    clienteEmail: "elena@ejemplo.com",
    productoNombre: "Mobile Data Pack",
    productId: "prod-mobile-data",
    totalCentavos: 1550,
    estado: "entregado",
    fecha: "2026-11-25",
  },
  {
    id: "ADM-1011",
    clienteNombre: "Jorge Ruiz",
    clienteEmail: "jorge@ejemplo.com",
    productoNombre: "Gift Card Console",
    productId: "prod-gift-console",
    totalCentavos: 5050,
    estado: "pendiente",
    fecha: "2026-11-24",
  },
  {
    id: "ADM-1012",
    clienteNombre: "Camila Torres",
    clienteEmail: "camila@ejemplo.com",
    productoNombre: "Streaming Family",
    productId: "prod-stream-family",
    totalCentavos: 2499,
    estado: "pagado",
    fecha: "2026-11-23",
  },
];

const CUSTOMERS: AdminCustomerRow[] = [
  {
    id: "cust-alex",
    nombre: accountMocks.user.nombre,
    email: accountMocks.user.email,
    rol: accountMocks.user.rol,
    fechaRegistro: "2025-06-12",
    totalGastadoCentavos: 5100,
  },
  {
    id: "cust-maria",
    nombre: "María López",
    email: "maria@ejemplo.com",
    rol: "cliente",
    fechaRegistro: "2025-08-03",
    totalGastadoCentavos: 1299,
  },
  {
    id: "cust-carlos",
    nombre: "Carlos Núñez",
    email: "carlos@ejemplo.com",
    rol: "cliente",
    fechaRegistro: "2025-09-18",
    totalGastadoCentavos: 1050,
  },
  {
    id: "cust-sofia",
    nombre: "Sofía Vargas",
    email: "sofia@ejemplo.com",
    rol: "revendedor",
    fechaRegistro: "2025-04-22",
    totalGastadoCentavos: 5050,
  },
  {
    id: "cust-diego",
    nombre: "Diego Rojas",
    email: "diego@ejemplo.com",
    rol: "cliente",
    fechaRegistro: "2026-01-09",
    totalGastadoCentavos: 2599,
  },
  {
    id: "cust-lucia",
    nombre: "Lucía Méndez",
    email: "lucia@ejemplo.com",
    rol: "revendedor",
    fechaRegistro: "2025-11-30",
    totalGastadoCentavos: 10050,
  },
  {
    id: "cust-ana",
    nombre: "Ana Pérez",
    email: "ana@ejemplo.com",
    rol: "cliente",
    fechaRegistro: "2026-02-14",
    totalGastadoCentavos: 1899,
  },
  {
    id: "cust-pedro",
    nombre: "Pedro Silva",
    email: "pedro@ejemplo.com",
    rol: "cliente",
    fechaRegistro: "2025-12-01",
    totalGastadoCentavos: 3999,
  },
  {
    id: "cust-elena",
    nombre: "Elena Castro",
    email: "elena@ejemplo.com",
    rol: "revendedor",
    fechaRegistro: "2025-07-07",
    totalGastadoCentavos: 1550,
  },
  {
    id: "cust-jorge",
    nombre: "Jorge Ruiz",
    email: "jorge@ejemplo.com",
    rol: "cliente",
    fechaRegistro: "2026-03-21",
    totalGastadoCentavos: 5050,
  },
  {
    id: "cust-camila",
    nombre: "Camila Torres",
    email: "camila@ejemplo.com",
    rol: "cliente",
    fechaRegistro: "2026-05-05",
    totalGastadoCentavos: 2499,
  },
  {
    id: "cust-raul",
    nombre: "Raúl Gómez",
    email: "raul@ejemplo.com",
    rol: "revendedor",
    fechaRegistro: "2025-10-11",
    totalGastadoCentavos: 0,
  },
];

const SUPPLIERS: AdminSupplier[] = [
  {
    id: "sup-stream",
    name: "StreamHub LatAm",
    connectionType: "api",
    status: "activo",
    lastSyncAt: "2026-12-01T14:30:00.000Z",
  },
  {
    id: "sup-codes",
    name: "GiftCodes Wholesale",
    connectionType: "api",
    status: "activo",
    lastSyncAt: "2026-11-30T22:10:00.000Z",
  },
  {
    id: "sup-mobile",
    name: "Recargas Manuales BO",
    connectionType: "manual",
    status: "activo",
    lastSyncAt: null,
  },
  {
    id: "sup-games",
    name: "GameKey Direct",
    connectionType: "api",
    status: "inactivo",
    lastSyncAt: "2026-11-20T09:00:00.000Z",
  },
  {
    id: "sup-wallet",
    name: "Wallet Bridge",
    connectionType: "api",
    status: "sin_configurar",
    lastSyncAt: null,
  },
  {
    id: "sup-soft",
    name: "Soft Licenses Desk",
    connectionType: "manual",
    status: "sin_configurar",
    lastSyncAt: null,
  },
];

/**
 * Cola de entregas — incluye el ítem manual de pnx-1003 y más filas
 * pendientes para paginar. purchasedAt con hora vs AS_OF_DATETIME.
 */
const MANUAL_DELIVERIES: AdminManualDeliveryRow[] = [
  {
    id: "item-stream-manual",
    orderId: "pnx-1003",
    orderNumero: "PNX-1003",
    clienteNombre: "Camila Torres",
    clienteEmail: "camila@ejemplo.com",
    productId: "prod-stream-family",
    productoNombre: "Streaming Familiar",
    deliveryType: "manual",
    estado: "pendiente",
    purchasedAt: "2026-11-30T08:00:00.000Z",
  },
  {
    id: "del-manual-002",
    orderId: "pnx-1010",
    orderNumero: "PNX-1010",
    clienteNombre: "Alex Rivera",
    clienteEmail: "alex@ejemplo.com",
    productId: "prod-stream",
    productoNombre: "Suscripción Streaming",
    deliveryType: "manual",
    estado: "pendiente",
    purchasedAt: "2026-12-01T10:00:00.000Z",
  },
  {
    id: "del-manual-003",
    orderId: "pnx-1011",
    orderNumero: "PNX-1011",
    clienteNombre: "María López",
    clienteEmail: "maria@ejemplo.com",
    productId: "prod-stream-plus",
    productoNombre: "Streaming Plus",
    deliveryType: "manual",
    estado: "pendiente",
    purchasedAt: "2026-12-01T16:30:00.000Z",
  },
  {
    id: "del-manual-004",
    orderId: "pnx-1012",
    orderNumero: "PNX-1012",
    clienteNombre: "Carlos Núñez",
    clienteEmail: "carlos@ejemplo.com",
    productId: "prod-stream-sports",
    productoNombre: "Streaming Deportes",
    deliveryType: "manual",
    estado: "pendiente",
    purchasedAt: "2026-11-30T20:00:00.000Z",
  },
  {
    id: "del-manual-005",
    orderId: "pnx-1013",
    orderNumero: "PNX-1013",
    clienteNombre: "Sofía Vargas",
    clienteEmail: "sofia@ejemplo.com",
    productId: "prod-stream-music",
    productoNombre: "Streaming Música",
    deliveryType: "manual",
    estado: "pendiente",
    purchasedAt: "2026-11-29T12:00:00.000Z",
  },
  {
    id: "del-manual-006",
    orderId: "pnx-1014",
    orderNumero: "PNX-1014",
    clienteNombre: "Diego Rojas",
    clienteEmail: "diego@ejemplo.com",
    productId: "prod-stream-kids",
    productoNombre: "Streaming Kids",
    deliveryType: "manual",
    estado: "pendiente",
    purchasedAt: "2026-12-01T05:00:00.000Z",
  },
  {
    id: "del-manual-007",
    orderId: "pnx-1015",
    orderNumero: "PNX-1015",
    clienteNombre: "Lucía Méndez",
    clienteEmail: "lucia@ejemplo.com",
    productId: "prod-stream-cinema",
    productoNombre: "Streaming Cine",
    deliveryType: "manual",
    estado: "pendiente",
    purchasedAt: "2026-11-28T18:00:00.000Z",
  },
  {
    id: "del-manual-008",
    orderId: "pnx-1016",
    orderNumero: "PNX-1016",
    clienteNombre: "Ana Pérez",
    clienteEmail: "ana@ejemplo.com",
    productId: "prod-stream-basic",
    productoNombre: "Streaming Básico",
    deliveryType: "manual",
    estado: "pendiente",
    purchasedAt: "2026-12-01T12:00:00.000Z",
  },
  {
    id: "del-manual-009",
    orderId: "pnx-1017",
    orderNumero: "PNX-1017",
    clienteNombre: "Pedro Silva",
    clienteEmail: "pedro@ejemplo.com",
    productId: "prod-stream",
    productoNombre: "Suscripción Streaming",
    deliveryType: "manual",
    estado: "pendiente",
    purchasedAt: "2026-11-30T02:00:00.000Z",
  },
  {
    id: "del-manual-010",
    orderId: "pnx-1018",
    orderNumero: "PNX-1018",
    clienteNombre: "Elena Castro",
    clienteEmail: "elena@ejemplo.com",
    productId: "prod-stream-family",
    productoNombre: "Streaming Familiar",
    deliveryType: "manual",
    estado: "pendiente",
    purchasedAt: "2026-12-01T17:00:00.000Z",
  },
  {
    id: "del-manual-011",
    orderId: "pnx-1019",
    orderNumero: "PNX-1019",
    clienteNombre: "Jorge Ruiz",
    clienteEmail: "jorge@ejemplo.com",
    productId: "prod-stream-plus",
    productoNombre: "Streaming Plus",
    deliveryType: "manual",
    estado: "pendiente",
    purchasedAt: "2026-11-30T15:00:00.000Z",
  },
  {
    id: "del-auto-done",
    orderId: "pnx-1001",
    orderNumero: "PNX-1001",
    clienteNombre: "Alex Rivera",
    clienteEmail: "alex@ejemplo.com",
    productId: "prod-stream",
    productoNombre: "Suscripción Streaming",
    deliveryType: "automatico",
    estado: "entregado",
    purchasedAt: "2026-12-01T09:00:00.000Z",
  },
  {
    id: "del-manual-done",
    orderId: "pnx-1009",
    orderNumero: "PNX-1009",
    clienteNombre: "Raúl Gómez",
    clienteEmail: "raul@ejemplo.com",
    productId: "prod-stream",
    productoNombre: "Suscripción Streaming",
    deliveryType: "manual",
    estado: "entregado",
    purchasedAt: "2026-11-25T10:00:00.000Z",
  },
];

const SUPPORT_TICKET_EXTRAS: Record<
  string,
  Pick<AdminSupportTicketRow, "clienteEmail" | "descripcion" | "messages">
> = {
  "TK-1042": {
    clienteEmail: "alex@ejemplo.com",
    descripcion:
      "No puedo entrar a la cuenta de Netflix Premium. Me dice que la contraseña es incorrecta.",
    messages: [
      {
        id: "msg-1042-1",
        author: "cliente",
        body: "Hola, desde ayer no entro. Probé resetear y nada.",
        sentAt: "2026-11-28T10:15:00.000Z",
      },
      {
        id: "msg-1042-2",
        author: "admin",
        body: "Recibimos tu ticket. Estamos revisando las credenciales del proveedor.",
        sentAt: "2026-11-28T11:40:00.000Z",
      },
      {
        id: "msg-1042-3",
        author: "cliente",
        body: "Ok, quedo atento. Gracias.",
        sentAt: "2026-11-28T12:05:00.000Z",
      },
    ],
  },
  "TK-1038": {
    clienteEmail: "sofia@ejemplo.com",
    descripcion:
      "El código de la Xbox Gift Card no canjea. Aparece como inválido en la tienda.",
    messages: [
      {
        id: "msg-1038-1",
        author: "cliente",
        body: "Intenté tres veces el código XB-9K4M y falla.",
        sentAt: "2026-11-20T09:00:00.000Z",
      },
      {
        id: "msg-1038-2",
        author: "admin",
        body: "Estamos validando el lote con el proveedor. Te avisamos hoy.",
        sentAt: "2026-11-20T15:20:00.000Z",
      },
    ],
  },
  "TK-1021": {
    clienteEmail: "diego@ejemplo.com",
    descripcion: "La cuenta de Steam Wallet quedó bloqueada después del login.",
    messages: [
      {
        id: "msg-1021-1",
        author: "cliente",
        body: "Me pide verificación por correo y no tengo acceso.",
        sentAt: "2026-10-14T08:00:00.000Z",
      },
      {
        id: "msg-1021-2",
        author: "admin",
        body: "Reasignamos una cuenta nueva. Revisá el correo con las credenciales.",
        sentAt: "2026-10-14T16:30:00.000Z",
      },
      {
        id: "msg-1021-3",
        author: "cliente",
        body: "Perfecto, ya entré. Gracias.",
        sentAt: "2026-10-14T17:10:00.000Z",
      },
    ],
  },
  "TK-1015": {
    clienteEmail: "maria@ejemplo.com",
    descripcion: "Spotify Familiar no acepta más miembros en el plan.",
    messages: [
      {
        id: "msg-1015-1",
        author: "cliente",
        body: "Quiero agregar a mi hermana y dice que el plan está lleno.",
        sentAt: "2026-09-30T11:00:00.000Z",
      },
      {
        id: "msg-1015-2",
        author: "admin",
        body: "Liberamos un slot. Probá de nuevo en unos minutos.",
        sentAt: "2026-09-30T14:45:00.000Z",
      },
    ],
  },
  "TK-1009": {
    clienteEmail: "pedro@ejemplo.com",
    descripcion: "PlayStation Store: el acceso falla al iniciar sesión desde PS5.",
    messages: [
      {
        id: "msg-1009-1",
        author: "cliente",
        body: "En la web entra, en consola no.",
        sentAt: "2026-09-12T19:00:00.000Z",
      },
      {
        id: "msg-1009-2",
        author: "admin",
        body: "Puede ser región. Estamos revisando el perfil asignado.",
        sentAt: "2026-09-13T09:30:00.000Z",
      },
      {
        id: "msg-1009-3",
        author: "cliente",
        body: "Avisame cuando tengan novedades.",
        sentAt: "2026-09-13T10:00:00.000Z",
      },
    ],
  },
};

function buildSupportTickets(): AdminSupportTicketRow[] {
  return MOCK_SUPPORT_TICKETS.map((ticket) => {
    const extra = SUPPORT_TICKET_EXTRAS[ticket.id];
    return {
      id: ticket.id,
      producto: ticket.producto,
      tipo: ticket.tipo,
      estado: ticket.estado,
      fecha: ticket.fecha,
      clienteEmail: extra?.clienteEmail ?? "cliente@ejemplo.com",
      descripcion:
        extra?.descripcion ?? "Sin descripción detallada en el mock.",
      messages: extra?.messages ?? [],
    };
  });
}

export const adminMocks: AdminMocks = {
  session: {
    user: {
      nombre: "Admin PlayNex",
      email: "admin@playnex.store",
      role: "admin",
      permissions: [
        "products",
        "orders",
        "customers",
        "inventory",
        "tickets",
        "settings",
        "deliveries",
        "suppliers",
      ],
    },
    theme: "dark",
  },
  dashboard: {
    asOfDate: AS_OF_DATE,
    asOfDateTime: AS_OF_DATETIME,
    ticketsAbiertos: 7,
  },
  products: PRODUCTS,
  orders: ORDERS,
  customers: CUSTOMERS,
  inventory: INVENTORY,
  manualDeliveries: MANUAL_DELIVERIES,
  suppliers: SUPPLIERS,
  supportTickets: buildSupportTickets(),
};

export const ADMIN_STOCK_LOW_THRESHOLD = 10;
export const ADMIN_MANUAL_WAIT_HOURS_THRESHOLD = 12;

export function productEstadoLabel(estado: AdminProductEstado): string {
  switch (estado) {
    case "activo":
      return "Activo";
    case "borrador":
      return "Borrador";
    case "agotado":
      return "Agotado";
  }
}

export function orderEstadoLabel(
  estado: AdminOrderRow["estado"],
): string {
  switch (estado) {
    case "pendiente":
      return "Pendiente";
    case "pagado":
      return "Pagado";
    case "entregado":
      return "Entregado";
    case "cancelado":
      return "Cancelado";
  }
}

export function customerRoleLabel(rol: AdminCustomerRow["rol"]): string {
  return rol === "revendedor" ? "Revendedor" : "Cliente";
}

export function supplierStatusLabel(
  status: AdminSupplier["status"],
): string {
  switch (status) {
    case "activo":
      return "Activo";
    case "inactivo":
      return "Inactivo";
    case "sin_configurar":
      return "Sin configurar";
  }
}

export function supplierConnectionLabel(
  type: AdminSupplier["connectionType"],
): string {
  return type === "api" ? "API" : "Manual";
}

export function countProductsForSupplier(
  products: AdminProductRow[],
  supplierId: string,
): number {
  return products.filter((p) => p.supplierId === supplierId).length;
}

export function supplierNameById(
  suppliers: AdminSupplier[],
  supplierId: string | null,
): string {
  if (!supplierId) return "Sin proveedor";
  return suppliers.find((s) => s.id === supplierId)?.name ?? "Sin proveedor";
}
