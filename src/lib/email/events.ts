import {
  EMAIL_EVENT_IDS,
  type EmailEventId,
  type EmailEventSpec,
  type EmailVariableSpec,
} from "./types";

/**
 * Allowlist por evento: la única fuente de qué puede interpolar una plantilla.
 * El renderer, el Admin y el worker validan contra este registro.
 */

// Variables compartidas: una sola definición para que `maxLength` no derive entre eventos.
const FULL_NAME: EmailVariableSpec = {
  name: "fullName",
  kind: "text",
  maxLength: 80,
  requiredInBody: false,
};
const ORDER_CODE: EmailVariableSpec = {
  name: "orderCode",
  kind: "text",
  maxLength: 40,
  requiredInBody: false,
};
const ORDER_TOTAL: EmailVariableSpec = {
  name: "orderTotal",
  kind: "text",
  maxLength: 40,
  requiredInBody: false,
};
const ORDER_URL: EmailVariableSpec = {
  name: "orderUrl",
  kind: "url",
  maxLength: 500,
  requiredInBody: false,
};
const SUPPORT_URL: EmailVariableSpec = {
  name: "supportUrl",
  kind: "url",
  maxLength: 500,
  requiredInBody: false,
};
const EXPIRES_IN_HOURS: EmailVariableSpec = {
  name: "expiresInHours",
  kind: "text",
  maxLength: 10,
  requiredInBody: false,
};
const EXPIRES_IN_MINUTES: EmailVariableSpec = {
  name: "expiresInMinutes",
  kind: "text",
  maxLength: 10,
  requiredInBody: false,
};

const EMAIL_EVENT_SPEC_BY_ID: Record<EmailEventId, EmailEventSpec> = {
  "cuenta.email_verify": {
    id: "cuenta.email_verify",
    audience: "cuenta",
    systemBlock: "none",
    variables: [
      FULL_NAME,
      { name: "verifyUrl", kind: "url", maxLength: 500, requiredInBody: true },
      EXPIRES_IN_HOURS,
    ],
  },
  "cuenta.password_reset": {
    id: "cuenta.password_reset",
    audience: "cuenta",
    systemBlock: "none",
    variables: [
      FULL_NAME,
      { name: "resetUrl", kind: "url", maxLength: 500, requiredInBody: true },
      EXPIRES_IN_MINUTES,
    ],
  },
  "cuenta.google_only": {
    id: "cuenta.google_only",
    audience: "cuenta",
    systemBlock: "none",
    variables: [
      FULL_NAME,
      { name: "loginUrl", kind: "url", maxLength: 500, requiredInBody: false },
      {
        name: "createPasswordUrl",
        kind: "url",
        maxLength: 500,
        requiredInBody: true,
      },
      EXPIRES_IN_MINUTES,
    ],
  },
  "cuenta.account_exists": {
    id: "cuenta.account_exists",
    audience: "cuenta",
    systemBlock: "none",
    variables: [
      FULL_NAME,
      { name: "loginUrl", kind: "url", maxLength: 500, requiredInBody: true },
      { name: "forgotUrl", kind: "url", maxLength: 500, requiredInBody: false },
    ],
  },
  "pagos.refund_state": {
    id: "pagos.refund_state",
    audience: "pagos",
    systemBlock: "none",
    variables: [
      { name: "status", kind: "text", maxLength: 20, requiredInBody: true },
      ORDER_CODE,
    ],
  },
  "pedido.manual_pendiente": {
    id: "pedido.manual_pendiente",
    audience: "pedido",
    systemBlock: "order",
    variables: [FULL_NAME, ORDER_CODE, ORDER_TOTAL, ORDER_URL, SUPPORT_URL],
  },
  "pedido.automatico_listo": {
    id: "pedido.automatico_listo",
    audience: "pedido",
    systemBlock: "order",
    variables: [FULL_NAME, ORDER_CODE, ORDER_TOTAL, ORDER_URL, SUPPORT_URL],
  },
  "seguridad.payment_config_changed": {
    id: "seguridad.payment_config_changed",
    audience: "pagos",
    systemBlock: "none",
    variables: [
      { name: "methodLabel", kind: "text", maxLength: 40, requiredInBody: true },
      { name: "entityKind", kind: "text", maxLength: 20, requiredInBody: false },
      { name: "fieldLabel", kind: "text", maxLength: 80, requiredInBody: false },
      { name: "version", kind: "text", maxLength: 20, requiredInBody: false },
      { name: "change", kind: "text", maxLength: 40, requiredInBody: true },
      { name: "maskedHint", kind: "text", maxLength: 512, requiredInBody: false },
      { name: "sha256Short", kind: "text", maxLength: 20, requiredInBody: false },
      { name: "actorLabel", kind: "text", maxLength: 200, requiredInBody: false },
      { name: "at", kind: "text", maxLength: 64, requiredInBody: false },
      { name: "correlationId", kind: "text", maxLength: 200, requiredInBody: false },
      SUPPORT_URL,
    ],
  },
};

/** Registro completo en el orden estable de `EMAIL_EVENT_IDS`. */
export const EMAIL_EVENT_SPECS: readonly EmailEventSpec[] = EMAIL_EVENT_IDS.map(
  (id) => EMAIL_EVENT_SPEC_BY_ID[id],
);

export function eventSpec(id: EmailEventId): EmailEventSpec {
  return EMAIL_EVENT_SPEC_BY_ID[id];
}

export function allowlistFor(id: EmailEventId): readonly EmailVariableSpec[] {
  return EMAIL_EVENT_SPEC_BY_ID[id].variables;
}
