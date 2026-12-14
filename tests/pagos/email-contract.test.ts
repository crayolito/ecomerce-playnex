import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import {
  buildPaymentConfigAlertVariables,
  PAYMENT_CONFIG_ALERT_DEDUP_PREFIX,
  PAYMENT_CONFIG_ALERT_TYPE,
  paymentConfigAlertDedupKey,
  paymentConfigAlertPayloadSchema,
  type PaymentConfigAlertPayload,
} from "../../src/lib/email/payment-config-alert-contract.ts";
import { defaultTemplateFor } from "../../src/lib/email/defaults.ts";
import { renderEmail } from "../../src/lib/email/render.ts";
import { sampleVariablesFor } from "../../src/lib/email/samples.ts";
import { allowlistFor } from "../../src/lib/email/events.ts";
import { EMAIL_EVENT_IDS } from "../../src/lib/email/types.ts";

const ACTOR = "Admin Seguridad";

function credentialPayload(overrides: Record<string, unknown> = {}) {
  return {
    methodCode: "binance_pay",
    entityKind: "credential",
    fieldKey: "api_key",
    change: "updated",
    maskedHint: "ABCD••••••••",
    actorUserId: randomUUID(),
    at: "2026-12-14T15:00:00.000Z",
    correlationId: randomUUID(),
    ...overrides,
  };
}

test("U6.1: evento registrado, default renderiza y override de plantilla es compatible", () => {
  assert.ok(
    (EMAIL_EVENT_IDS as readonly string[]).includes(
      "seguridad.payment_config_changed",
    ),
  );
  assert.equal(PAYMENT_CONFIG_ALERT_TYPE, "seguridad.payment_config_changed");
  assert.equal(paymentConfigAlertDedupKey("audit-1"), `${PAYMENT_CONFIG_ALERT_DEDUP_PREFIX}audit-1`);

  const template = defaultTemplateFor("seguridad.payment_config_changed");
  const rendered = renderEmail({
    eventId: "seguridad.payment_config_changed",
    ...template,
    variables: sampleVariablesFor("seguridad.payment_config_changed"),
    context: {
      appUrl: "https://playnexstore.com",
      storeName: "PlayNexStore",
      supportEmail: "soporte@playnexstore.com",
      supportUrl: "https://playnexstore.com/soporte",
      year: 2026,
    },
  });
  assert.equal(rendered.ok, true);
  if (!rendered.ok) return;
  assert.match(rendered.subject, /seguridad/i);
  for (const fragment of [
    "Binance Pay",
    "API Key",
    "ABCD••••••••",
    "actualizada",
    "admin@playnexstore.com",
    "00000000-0000-4000-8000-000000000000",
    "https://playnexstore.com/soporte",
    "Si no reconocés este cambio",
  ]) {
    assert.ok(rendered.text.includes(fragment), `texto debe incluir ${fragment}`);
    assert.ok(rendered.html.includes(fragment), `html debe incluir ${fragment}`);
  }
  const required = allowlistFor("seguridad.payment_config_changed")
    .filter((variable) => variable.requiredInBody)
    .map((variable) => variable.name);
  for (const name of required) {
    assert.ok(template.bodyText.includes(`{{${name}}}`), name);
  }

  // Override: un texto arbitrario con el allowlist del evento renderiza igual.
  const custom = renderEmail({
    eventId: "seguridad.payment_config_changed",
    subject: "Cambio de {{methodLabel}}",
    bodyText:
      "{{methodLabel}}: {{change}} en {{fieldLabel}} por {{actorLabel}} ({{correlationId}}) — {{supportUrl}}",
    variables: sampleVariablesFor("seguridad.payment_config_changed"),
    context: {
      appUrl: "https://playnexstore.com",
      storeName: "PlayNexStore",
      supportEmail: null,
      supportUrl: "https://playnexstore.com/soporte",
      year: 2026,
    },
  });
  assert.equal(custom.ok, true);
  if (custom.ok) {
    assert.equal(custom.subject, "Cambio de Binance Pay");
    assert.ok(custom.text.includes("actualizada en API Key"));
  }
});

test("U6 contrato: payload Zod strict, variables sin secretos y sin campos extra", () => {
  const sentinel = `BNB-CENT-${randomUUID()}`;
  const payload = credentialPayload();
  const parsed = paymentConfigAlertPayloadSchema.parse(payload);
  assert.deepEqual(parsed, payload);

  assert.equal(
    paymentConfigAlertPayloadSchema.safeParse({ ...payload, apiSecret: sentinel }).success,
    false,
  );
  assert.equal(
    paymentConfigAlertPayloadSchema.safeParse({ ...payload, blob: sentinel }).success,
    false,
  );
  assert.equal(
    paymentConfigAlertPayloadSchema.safeParse({ ...payload, fieldKey: "is_enabled" }).success,
    false,
  );

  const vars = buildPaymentConfigAlertVariables(parsed as PaymentConfigAlertPayload, {
    actorLabel: ACTOR,
    supportUrl: "https://playnexstore.com/soporte",
  });
  assert.equal(vars.methodLabel, "Binance Pay");
  assert.equal(vars.entityKind, "credential");
  assert.equal(vars.fieldLabel, "API Key");
  assert.equal(vars.change, "actualizada");
  assert.equal(vars.maskedHint, payload.maskedHint);
  assert.equal(vars.version, "");
  assert.equal(vars.sha256Short, "");
  assert.equal(vars.actorLabel, ACTOR);
  assert.equal(vars.at, payload.at);
  assert.equal(vars.correlationId, payload.correlationId);
  assert.equal(vars.supportUrl, "https://playnexstore.com/soporte");
  assert.ok(!JSON.stringify(vars).includes(sentinel));

  const qrPayload = {
    methodCode: "binance_pay",
    entityKind: "qr",
    version: 7,
    change: "rollback",
    sha256: "abcdef0123456789".repeat(4),
    actorUserId: randomUUID(),
    at: "2026-12-14T15:00:00.000Z",
    correlationId: randomUUID(),
  };
  const qrParsed = paymentConfigAlertPayloadSchema.parse(qrPayload);
  const qrVars = buildPaymentConfigAlertVariables(qrParsed, {
    actorLabel: ACTOR,
    supportUrl: "https://playnexstore.com/soporte",
  });
  assert.equal(qrVars.version, "v7");
  assert.equal(qrVars.sha256Short, "abcdef01");
  assert.equal(qrVars.change, "restaurada por rollback");
  assert.equal(qrVars.fieldLabel, "");
  assert.equal(qrVars.maskedHint, "");
});
