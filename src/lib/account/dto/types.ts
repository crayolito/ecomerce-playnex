/**
 * Contrato de lectura de `/cuenta` (DTO allowlist). Nada de objetos de la DB
 * completos: solo los campos que la UI necesita. Los `numeric` viajan como
 * string (nunca float en el cliente).
 */
import type { WalletEntryMoney } from "../../currency/wallet-money";

export type AccountSummaryDTO = {
  fullName: string | null;
  email: string;
  emailVerified: boolean;
  /** Saldo USD como string (`numeric(14,2)`), `"0.00"` si no hay wallet. */
  balanceUsd: string;
  ordersCount: number;
};

/**
 * Categoría legible del ítem derivada del producto y su tipo de entrega
 * (nunca expone IDs internos ni datos del proveedor).
 */
export type AccountOrderItemType =
  | "manual_topup"
  | "code_pool"
  | "account_pool"
  | "manual_chat"
  | "provider"
  | "own_stock";

/** Último estado relevante de `refunds` para el ítem (sin motivos ni refs). */
export type AccountOrderRefundStatus = "requested" | "approved" | "done" | "rejected";

export type AccountOrderItemDTO = {
  id: string;
  productTitle: string;
  variantName: string;
  /** Admin Accounts/Codes: the UI omits the variant. */
  hideVariant?: boolean;
  quantity: number;
  fulfillmentStatus: string;
  /** Tipo legible del producto/entrega para mostrar al comprador. */
  productType: AccountOrderItemType;
  /** Estado del último reembolso del ítem; `null` si nunca hubo uno. */
  refundStatus: AccountOrderRefundStatus | null;
  deliveredAt: string | null;
  /** Slug del producto para enlazar/volver a comprar (null si fue borrado). */
  productSlug: string | null;
  /** Portada del producto (mismo allowlist que el catálogo: public_id/versión/tamaño). */
  imagePublicId: string | null;
  imageVersion: number | null;
  imageWidth: number | null;
  imageHeight: number | null;
  /** Contenido digital entregado disponible para revelar en `/cuenta/giftcards`. */
  hasDigitalContent: boolean;
};

export type AccountOrderDTO = {
  id: string;
  publicCode: string;
  status: string;
  /** ISO-8601. */
  createdAt: string;
  currency: string;
  total: string;
  /** Total y moneda para la vista del cliente (S3). */
  displayTotal: string;
  displayCurrency: string;
  items: AccountOrderItemDTO[];
};

export type AccountOrdersDTO = {
  orders: AccountOrderDTO[];
  nextCursor: string | null;
};

/**
 * Signed amounts: the panel tells credits from debits without recomputing.
 * `historical` entries are the BOB movements recorded before the USD conversion.
 */
export type WalletLedgerEntryDTO = {
  id: string;
  /** `wallet_ledger.entry_type` (allowlist de la DB, no un enum inventado). */
  type: string;
  createdAt: string;
  ref: string | null;
} & WalletEntryMoney;

export type WalletDTO = {
  balanceUsd: string;
  ledger: WalletLedgerEntryDTO[];
  nextCursor: string | null;
};

export type AccountSettingsDTO = {
  fullName: string | null;
  email: string;
  phone: string | null;
  emailVerified: boolean;
  /** AC-SES-3: la UI nunca recibe el hash, solo si existe contraseña. */
  hasPassword: boolean;
  googleLinked: boolean;
};

/** Ítem entregado con contenido digital (AC-P5). El contenido NO viaja acá. */
export type AccountGiftcardDTO = {
  orderItemId: string;
  productTitle: string;
  variantName: string;
  /** Admin Accounts/Codes: the UI omits the variant. */
  hideVariant?: boolean;
  quantity: number;
  /** ISO-8601. */
  deliveredAt: string;
};

export type AccountGiftcardsDTO = {
  giftcards: AccountGiftcardDTO[];
};

/** Fila aplanada del reveal por ítem (AC-P6): `label`/`value`, nada del blob. */
export type DeliveryContentFieldDTO = {
  label: string;
  value: string;
};

export type AccountDeliveryContentDTO = {
  fields: DeliveryContentFieldDTO[];
};
