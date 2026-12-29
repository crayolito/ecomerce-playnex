/**
 * Contrato del motor de plantillas de correo. Módulo isomorfo: lo consume el
 * renderer en el servidor y la preview del Admin en el cliente, por eso no lleva
 * `server-only` ni imports de Node.
 */

export const EMAIL_EVENT_IDS = [
  "cuenta.email_verify",
  "cuenta.password_reset",
  "cuenta.google_only",
  "cuenta.account_exists",
  "pagos.refund_state",
  "pedido.manual_pendiente",
  "pedido.automatico_listo",
  "seguridad.payment_config_changed",
] as const;

export type EmailEventId = (typeof EMAIL_EVENT_IDS)[number];

export type EmailVariableKind = "text" | "url";

/** Una variable que la plantilla de un evento puede interpolar con `{{name}}`. */
export type EmailVariableSpec = {
  readonly name: string;
  readonly kind: EmailVariableKind;
  readonly maxLength: number;
  /** Si el cuerpo editable debe usar la variable para que el correo tenga la acción. */
  readonly requiredInBody: boolean;
};

export type EmailEventSpec = {
  readonly id: EmailEventId;
  readonly audience: "cuenta" | "pagos" | "pedido";
  readonly variables: readonly EmailVariableSpec[];
  /** Bloque fijo (no editable) que el renderer agrega después del cuerpo. */
  readonly systemBlock: "none" | "order";
};

export type EmailVariables = Readonly<Record<string, string>>;

export type OrderEmailSystemItem = {
  productTitle: string;
  variantName: string;
  /** Admin Accounts/Codes: the UI omits the variant. */
  hideVariant?: boolean;
  quantity: number;
  lineTotal: string;
  /** Etiqueta ya traducida por `itemStatusLabel`. */
  statusLabel: string;
  /** Etiqueta ya traducida por `deliveryTypeLabel`. */
  deliveryLabel: string;
};

/**
 * Resumen del pedido que el correo puede mostrar. Nunca incluye contenido
 * entregado, `input_data`, `failure_reason` ni IDs internos.
 */
export type OrderEmailSystemBlock = {
  orderCode: string;
  items: readonly OrderEmailSystemItem[];
  total: string;
  orderUrl: string;
  supportUrl: string;
  supportEmail: string | null;
};

export type TemplateErrorCode =
  | "EMPTY_TEMPLATE"
  | "TEMPLATE_TOO_LONG"
  | "UNKNOWN_VARIABLE"
  | "MISSING_VARIABLE"
  | "MISSING_REQUIRED_IN_BODY"
  | "VALUE_TOO_LONG"
  | "INVALID_VALUE"
  | "INVALID_URL"
  | "SUBJECT_INVALID";

export type RenderedEmail = {
  ok: true;
  subject: string;
  html: string;
  text: string;
};

export type TemplateValidationError = {
  ok: false;
  code: TemplateErrorCode;
  variable?: string;
};

export type RenderResult = RenderedEmail | TemplateValidationError;

export type RenderInput = {
  eventId: EmailEventId;
  subject: string;
  bodyText: string;
  variables: EmailVariables;
  system?: OrderEmailSystemBlock;
  context: {
    appUrl: string;
    storeName: string;
    supportEmail: string | null;
    supportUrl: string;
    year: number;
  };
};
