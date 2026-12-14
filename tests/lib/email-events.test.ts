/**
 * Nivel 1 — AC-EM-01 (registro y allowlist).
 *
 * Fija los 8 eventos exactos y la allowlist de cada uno: `kind`, `maxLength` y
 * `requiredInBody`. La detección de `{{noExiste}}` en el render se cubre en
 * `email-render.test.ts`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  EMAIL_EVENT_IDS,
  type EmailEventId,
  type EmailVariableKind,
} from "../../src/lib/email/types.ts";
import {
  EMAIL_EVENT_SPECS,
  allowlistFor,
  eventSpec,
} from "../../src/lib/email/events.ts";
import {
  deliveryTypeLabel,
  itemStatusLabel,
} from "../../src/lib/email/labels.ts";

type ExpectedVariable = {
  name: string;
  kind: EmailVariableKind;
  maxLength: number;
  requiredInBody: boolean;
};

const EXPECTED_ALLOWLIST: Record<EmailEventId, ExpectedVariable[]> = {
  "cuenta.email_verify": [
    { name: "fullName", kind: "text", maxLength: 80, requiredInBody: false },
    { name: "verifyUrl", kind: "url", maxLength: 500, requiredInBody: true },
    { name: "expiresInHours", kind: "text", maxLength: 10, requiredInBody: false },
  ],
  "cuenta.password_reset": [
    { name: "fullName", kind: "text", maxLength: 80, requiredInBody: false },
    { name: "resetUrl", kind: "url", maxLength: 500, requiredInBody: true },
    {
      name: "expiresInMinutes",
      kind: "text",
      maxLength: 10,
      requiredInBody: false,
    },
  ],
  "cuenta.google_only": [
    { name: "fullName", kind: "text", maxLength: 80, requiredInBody: false },
    { name: "loginUrl", kind: "url", maxLength: 500, requiredInBody: false },
    {
      name: "createPasswordUrl",
      kind: "url",
      maxLength: 500,
      requiredInBody: true,
    },
    {
      name: "expiresInMinutes",
      kind: "text",
      maxLength: 10,
      requiredInBody: false,
    },
  ],
  "cuenta.account_exists": [
    { name: "fullName", kind: "text", maxLength: 80, requiredInBody: false },
    { name: "loginUrl", kind: "url", maxLength: 500, requiredInBody: true },
    { name: "forgotUrl", kind: "url", maxLength: 500, requiredInBody: false },
  ],
  "pagos.refund_state": [
    { name: "status", kind: "text", maxLength: 20, requiredInBody: true },
    { name: "orderCode", kind: "text", maxLength: 40, requiredInBody: false },
  ],
  "pedido.manual_pendiente": [
    { name: "fullName", kind: "text", maxLength: 80, requiredInBody: false },
    { name: "orderCode", kind: "text", maxLength: 40, requiredInBody: false },
    { name: "orderTotal", kind: "text", maxLength: 40, requiredInBody: false },
    { name: "orderUrl", kind: "url", maxLength: 500, requiredInBody: false },
    { name: "supportUrl", kind: "url", maxLength: 500, requiredInBody: false },
  ],
  "pedido.automatico_listo": [
    { name: "fullName", kind: "text", maxLength: 80, requiredInBody: false },
    { name: "orderCode", kind: "text", maxLength: 40, requiredInBody: false },
    { name: "orderTotal", kind: "text", maxLength: 40, requiredInBody: false },
    { name: "orderUrl", kind: "url", maxLength: 500, requiredInBody: false },
    { name: "supportUrl", kind: "url", maxLength: 500, requiredInBody: false },
  ],
  "seguridad.payment_config_changed": [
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
    { name: "supportUrl", kind: "url", maxLength: 500, requiredInBody: false },
  ],
};

test("el registro expone exactamente los 8 IDs, sin extras ni duplicados", () => {
  assert.deepEqual([...EMAIL_EVENT_IDS], Object.keys(EXPECTED_ALLOWLIST));
  assert.equal(new Set(EMAIL_EVENT_IDS).size, 8);

  assert.equal(EMAIL_EVENT_SPECS.length, 8);
  assert.deepEqual(
    EMAIL_EVENT_SPECS.map((spec) => spec.id),
    [...EMAIL_EVENT_IDS],
  );
});

test("cada evento declara su allowlist completa (kind, maxLength, requiredInBody)", () => {
  for (const id of EMAIL_EVENT_IDS) {
    const allowlist = allowlistFor(id).map((variable) => ({
      name: variable.name,
      kind: variable.kind,
      maxLength: variable.maxLength,
      requiredInBody: variable.requiredInBody,
    }));
    assert.deepEqual(allowlist, EXPECTED_ALLOWLIST[id], `allowlist de ${id}`);

    // Sin nombres repetidos: un token con el mismo nombre no puede resolverse dos veces.
    const names = allowlist.map((variable) => variable.name);
    assert.equal(new Set(names).size, names.length, `duplicados en ${id}`);
  }
});

test("eventSpec y allowlistFor devuelven la misma entrada que el registro", () => {
  for (const spec of EMAIL_EVENT_SPECS) {
    assert.equal(eventSpec(spec.id), spec);
    assert.deepEqual(allowlistFor(spec.id), spec.variables);
  }
});

test("requiredInBody: verifyUrl en cuenta y status en refund; pedidos sin requeridas", () => {
  const requiredNames = (id: EmailEventId) =>
    allowlistFor(id)
      .filter((variable) => variable.requiredInBody)
      .map((variable) => variable.name);

  assert.deepEqual(requiredNames("cuenta.email_verify"), ["verifyUrl"]);
  assert.deepEqual(requiredNames("cuenta.password_reset"), ["resetUrl"]);
  assert.deepEqual(requiredNames("cuenta.google_only"), ["createPasswordUrl"]);
  assert.deepEqual(requiredNames("cuenta.account_exists"), ["loginUrl"]);
  assert.deepEqual(requiredNames("pagos.refund_state"), ["status"]);
  assert.deepEqual(requiredNames("pedido.manual_pendiente"), []);
  assert.deepEqual(requiredNames("pedido.automatico_listo"), []);
  assert.deepEqual(requiredNames("seguridad.payment_config_changed"), [
    "methodLabel",
    "change",
  ]);
});

test("fullName nunca es requerida en el cuerpo (el admin puede no saludar)", () => {
  for (const id of EMAIL_EVENT_IDS) {
    const fullName = allowlistFor(id).find(
      (variable) => variable.name === "fullName",
    );
    if (fullName) assert.equal(fullName.requiredInBody, false, id);
  }
});

test("systemBlock y audiencia: order solo en los 2 eventos de pedido", () => {
  const expectedAudience: Record<EmailEventId, "cuenta" | "pagos" | "pedido"> = {
    "cuenta.email_verify": "cuenta",
    "cuenta.password_reset": "cuenta",
    "cuenta.google_only": "cuenta",
    "cuenta.account_exists": "cuenta",
    "pagos.refund_state": "pagos",
    "pedido.manual_pendiente": "pedido",
    "pedido.automatico_listo": "pedido",
    "seguridad.payment_config_changed": "pagos",
  };

  for (const id of EMAIL_EVENT_IDS) {
    const spec = eventSpec(id);
    assert.equal(spec.audience, expectedAudience[id], `audiencia de ${id}`);
    assert.equal(
      spec.systemBlock,
      id.startsWith("pedido.") ? "order" : "none",
      `bloque de sistema de ${id}`,
    );
  }
});

test("itemStatusLabel traduce los estados del pedido y deja crudo el desconocido", () => {
  assert.equal(itemStatusLabel("delivered"), "Listo");
  assert.equal(itemStatusLabel("awaiting_manual"), "En preparación");
  assert.equal(itemStatusLabel("pending"), "En preparación");
  assert.equal(itemStatusLabel("reserved"), "En preparación");
  assert.equal(itemStatusLabel("processing"), "En preparación");
  assert.equal(itemStatusLabel("failed"), "En revisión");
  assert.equal(itemStatusLabel("cancelled"), "Cancelado");
  assert.equal(itemStatusLabel("estado-raro"), "estado-raro");
});

test("deliveryTypeLabel traduce los tipos de entrega y deja crudo el desconocido", () => {
  assert.equal(deliveryTypeLabel("own_stock"), "Entrega automática");
  assert.equal(deliveryTypeLabel("provider_code"), "Entrega automática");
  assert.equal(deliveryTypeLabel("provider_topup"), "Entrega automática");
  assert.equal(deliveryTypeLabel("manual_chat"), "Entrega manual");
  assert.equal(deliveryTypeLabel("fulfillment-raro"), "fulfillment-raro");
});
