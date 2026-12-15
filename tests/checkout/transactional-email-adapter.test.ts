import assert from "node:assert/strict";
import test from "node:test";
import {
  createGmailSmtpEmailAdapter,
  type TransactionalEmailMessage,
} from "../../src/features/checkout/lib/email/transactional-email.ts";
import { defaultTemplateFor } from "../../src/lib/email/defaults.ts";
import { allowlistFor } from "../../src/lib/email/events.ts";
import { renderEmail } from "../../src/lib/email/render.ts";
import type { EffectiveEmailTemplate } from "../../src/lib/email/template-store.ts";
import type {
  EmailEventId,
  OrderEmailSystemBlock,
  RenderInput,
  RenderResult,
} from "../../src/lib/email/types.ts";

/**
 * Nivel 2 — AC-EM-07 (HTML + texto + asunto de plantilla), AC-EM-20
 * (`providerMessageId` propagado) y AC-EM-24 (los correos de cuenta y refund
 * siguen saliendo por el mismo puerto).
 */

const TO = "cliente@test.local";

const ENV: NodeJS.ProcessEnv = {
  NODE_ENV: "test",
  SMTP_HOST: "smtp.test.local",
  SMTP_USER: "no-reply@playnexstore.com",
  SMTP_PASS: "secreto-smtp",
  SMTP_FROM: "pedidos@playnexstore.com",
  SMTP_FROM_NAME: "PlayNexStore",
  SMTP_REPLY_TO: "soporte@playnexstore.com",
  NEXT_PUBLIC_APP_URL: "https://playnexstore.com",
};

const ORDER_SYSTEM: OrderEmailSystemBlock = {
  orderCode: "PX-000123",
  items: [
    {
      productTitle: "Juego de prueba",
      variantName: "Standard",
      quantity: 1,
      lineTotal: "BOB 250.00",
      statusLabel: "Entregado",
      deliveryLabel: "Entrega automática",
    },
  ],
  total: "BOB 250.00",
  orderUrl: "https://playnexstore.com/pedido/PRUEBA-NO-REAL",
  supportUrl: "https://playnexstore.com/soporte",
  supportEmail: "soporte@playnexstore.com",
};

const ORDER_VARIABLES = {
  fullName: "Ana Pérez",
  orderCode: "PX-000123",
  orderTotal: "BOB 250.00",
  orderUrl: "https://playnexstore.com/pedido/PRUEBA-NO-REAL",
  supportUrl: "https://playnexstore.com/soporte",
};

const MESSAGES: TransactionalEmailMessage[] = [
  {
    template: "cuenta.email_verify",
    to: TO,
    variables: {
      fullName: "Ana Pérez",
      verifyUrl: "https://playnexstore.com/verificar-correo?token=PRUEBA",
      expiresInHours: 24,
    },
  },
  {
    template: "cuenta.password_reset",
    to: TO,
    variables: {
      fullName: "Ana Pérez",
      resetUrl: "https://playnexstore.com/recuperar-contrasena?token=PRUEBA",
      expiresInMinutes: 60,
    },
  },
  {
    template: "cuenta.google_only",
    to: TO,
    variables: {
      fullName: "Ana Pérez",
      loginUrl: "https://playnexstore.com/login",
      createPasswordUrl: "https://playnexstore.com/recuperar-contrasena?token=PRUEBA",
      expiresInMinutes: 60,
    },
  },
  {
    template: "cuenta.account_exists",
    to: TO,
    variables: {
      fullName: "Ana Pérez",
      loginUrl: "https://playnexstore.com/login",
      forgotUrl: "https://playnexstore.com/recuperar-contrasena",
    },
  },
  {
    template: "pagos.refund_state",
    to: TO,
    variables: { status: "completado", orderCode: "PX-000123" },
  },
  {
    template: "pedido.manual_pendiente",
    to: TO,
    variables: ORDER_VARIABLES,
    system: ORDER_SYSTEM,
  },
  {
    template: "pedido.automatico_listo",
    to: TO,
    variables: ORDER_VARIABLES,
    system: ORDER_SYSTEM,
  },
  {
    template: "seguridad.payment_config_changed",
    to: TO,
    variables: {
      methodLabel: "Binance Pay",
      entityKind: "credential",
      fieldLabel: "API Key",
      version: "",
      change: "actualizada",
      maskedHint: "ABCD••••••••",
      sha256Short: "",
      actorLabel: "Admin Demo",
      at: "2026-12-14T15:00:00.000Z",
      correlationId: "00000000-0000-4000-8000-000000000000",
      supportUrl: "https://playnexstore.com/soporte",
    },
  },
];

type SentInput = {
  from: string;
  to: string;
  subject: string;
  text: string;
  html?: string;
  replyTo?: string;
};

/** Plantilla efectiva sin DB: el default de código del evento. */
function defaultTemplate(id: EmailEventId): EffectiveEmailTemplate {
  const fallback = defaultTemplateFor(id);
  return {
    subject: fallback.subject,
    bodyText: fallback.bodyText,
    bodyHtml: "",
    variablesSchema: allowlistFor(id),
    source: "default",
    version: 0,
  };
}

function adapterWith(overrides: {
  env?: NodeJS.ProcessEnv;
  renderEmail?: (input: RenderInput) => RenderResult;
  sendMail?: (input: SentInput) => Promise<{ messageId?: string }>;
} = {}): { port: ReturnType<typeof createGmailSmtpEmailAdapter>; sent: SentInput[]; calls: () => number } {
  const sent: SentInput[] = [];
  let calls = 0;
  const port = createGmailSmtpEmailAdapter({
    env: overrides.env ?? ENV,
    transport: {
      async sendMail(input) {
        calls += 1;
        sent.push(input);
        return overrides.sendMail ? overrides.sendMail(input) : { messageId: "<msg-1@playnexstore.com>" };
      },
    },
    resolveTemplate: async (id) => defaultTemplate(id),
    renderEmail: overrides.renderEmail ?? renderEmail,
  });
  return { port, sent, calls: () => calls };
}

function withEnvelope(message: TransactionalEmailMessage, index: number) {
  return {
    ...message,
    correlationId: `corr-${index}`,
    idempotencyKey: `idem-${index}`,
  };
}

test("AC-EM-07/24: los 8 eventos renderizan y llegan al transporte con texto y HTML", async () => {
  const { port, sent } = adapterWith();

  for (const [index, message] of MESSAGES.entries()) {
    const result = await port.send(withEnvelope(message, index));
    assert.ok(result.ok, `evento ${message.template} debe enviarse`);
    assert.equal(result.providerMessageId, "<msg-1@playnexstore.com>", "providerMessageId del transporte");
  }

  assert.equal(sent.length, MESSAGES.length);
  for (const [index, input] of sent.entries()) {
    assert.equal(input.to, TO);
    assert.equal(input.from, "PlayNexStore <pedidos@playnexstore.com>");
    assert.equal(input.replyTo, "soporte@playnexstore.com");
    assert.ok(input.subject.length > 0, "asunto de la plantilla");
    assert.ok(input.text.length > 0, "parte de texto");
    assert.ok(input.html?.includes("<!doctype html>"), "HTML del renderer");
    assert.ok(!input.text.includes("{{"), "sin tokens sin resolver en el texto");
    assert.ok(!input.html?.includes("{{"), "sin tokens sin resolver en el HTML");
    assert.equal(sent[index]?.subject, input.subject);
  }
});

test("AC-EM-07: el correo de pedido lleva el bloque de sistema y links absolutos", async () => {
  const { port, sent } = adapterWith();
  const orderMessage = MESSAGES.find((message) => message.template === "pedido.manual_pendiente");
  assert.ok(orderMessage);

  const result = await port.send(withEnvelope(orderMessage, 0));
  assert.ok(result.ok);
  const [input] = sent;
  assert.ok(input.subject.includes("PX-000123"), "asunto con el código del pedido");
  assert.ok(input.text.includes("Resumen del pedido"), "bloque de sistema en texto");
  assert.ok(input.html?.includes("Juego de prueba"), "ítem en el HTML");
  assert.ok(
    input.html?.includes('href="https://playnexstore.com/pedido/PRUEBA-NO-REAL"'),
    "link absoluto al pedido",
  );
});

test("AC-EM-14: sin SMTP configurado devuelve SMTP_CONFIG_MISSING sin tocar el transporte", async () => {
  const { port, calls } = adapterWith({
    env: {
      NODE_ENV: "test",
      SMTP_HOST: "smtp.test.local",
      SMTP_USER: "no-reply@playnexstore.com",
    },
  });

  const result = await port.send(withEnvelope(MESSAGES[0], 0));
  assert.deepEqual(result, { ok: false, code: "SMTP_CONFIG_MISSING", retryable: false });
  assert.equal(calls(), 0, "no se intenta enviar sin credenciales");
});

test("una plantilla que no renderiza devuelve TEMPLATE_INVALID sin reintento", async () => {
  const { port, calls } = adapterWith({
    renderEmail: () => ({ ok: false, code: "SUBJECT_INVALID" }),
  });

  const result = await port.send(withEnvelope(MESSAGES[0], 0));
  assert.deepEqual(result, { ok: false, code: "TEMPLATE_INVALID", retryable: false });
  assert.equal(calls(), 0, "no se envía una plantilla corrupta");
});

test("un fallo del transporte devuelve SMTP_SEND_FAILED retryable", async () => {
  const { port } = adapterWith({
    sendMail: async () => {
      throw new Error("ECONNRESET");
    },
  });

  const result = await port.send(withEnvelope(MESSAGES[4], 0));
  assert.deepEqual(result, { ok: false, code: "SMTP_SEND_FAILED", retryable: true });
});
