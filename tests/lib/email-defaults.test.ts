import assert from "node:assert/strict";
import test from "node:test";
import { defaultTemplateFor } from "../../src/lib/email/defaults";
import { allowlistFor } from "../../src/lib/email/events";
import { renderEmail } from "../../src/lib/email/render";
import { sampleVariablesFor, sampleOrderSystemBlock } from "../../src/lib/email/samples";
import type {
  EmailEventId,
  RenderResult,
  RenderedEmail,
} from "../../src/lib/email/types";

const CONTEXT = {
  appUrl: "https://playnexstore.com",
  storeName: "PlayNexStore",
  supportEmail: "soporte@playnexstore.com",
  supportUrl: "https://playnexstore.com/soporte",
  year: 2026,
};

/** Eventos cuya plantilla por defecto se cubre en esta unidad de cuenta/pagos. */
const ACCOUNT_EVENT_IDS: readonly EmailEventId[] = [
  "cuenta.email_verify",
  "cuenta.password_reset",
  "cuenta.google_only",
  "cuenta.account_exists",
  "pagos.refund_state",
  "seguridad.payment_config_changed",
];

function renderedOrFail(result: RenderResult): RenderedEmail {
  if (!result.ok) {
    assert.fail(
      `render falló: ${result.code}${result.variable ? ` (${result.variable})` : ""}`,
    );
  }
  return result;
}

function renderDefault(id: EmailEventId): RenderedEmail {
  return renderedOrFail(
    renderEmail({
      eventId: id,
      ...defaultTemplateFor(id),
      variables: sampleVariablesFor(id),
      context: CONTEXT,
    }),
  );
}

test("AC-EM-07: cada default de cuenta/pagos renderiza con sus samples", () => {
  for (const id of ACCOUNT_EVENT_IDS) {
    const result = renderDefault(id);
    assert.ok(result.subject.length >= 1 && result.subject.length <= 200, id);
    assert.ok(!/[\r\n]/.test(result.subject), `${id}: asunto en una línea`);
    assert.ok(result.html.startsWith("<!doctype html>"), id);
    assert.ok(result.html.includes('lang="es"'), id);
    assert.match(result.html, /<img[^>]+alt="[^"]+"/);
    assert.ok(!result.html.includes("<script"), id);
    assert.ok(result.html.includes('style="'), `${id}: CSS inline`);
    assert.match(result.text, /https:\/\/playnexstore\.com/);
    assert.ok(!/<\/?[a-z][^>]*>/i.test(result.text), `${id}: texto sin tags`);
    assert.ok(!result.html.includes('href="#"'), `${id}: footer sin #`);
    assert.ok(result.html.includes(String(CONTEXT.year)), `${id}: año vigente`);
  }
});

test("AC-EM-03: cada default usa su variable de acción requerida", () => {
  for (const id of ACCOUNT_EVENT_IDS) {
    const { bodyText } = defaultTemplateFor(id);
    for (const variable of allowlistFor(id)) {
      if (!variable.requiredInBody) continue;
      assert.ok(
        bodyText.includes(`{{${variable.name}}}`),
        `${id} debe usar {{${variable.name}}}`,
      );
    }
  }
});

test("AC-EM-19: el reembolso no expone el código interno del pedido", () => {
  const result = renderDefault("pagos.refund_state");
  assert.ok(result.text.includes("aprobado"));
  assert.ok(!result.text.includes("PX-000123"));
  assert.ok(!result.html.includes("PX-000123"));
});

test("samples: un valor por variable de la allowlist", () => {
  for (const id of ACCOUNT_EVENT_IDS) {
    const samples = sampleVariablesFor(id);
    const names = allowlistFor(id).map((variable) => variable.name);
    assert.deepEqual(Object.keys(samples).sort(), [...names].sort(), id);
    for (const name of names) {
      assert.equal(typeof samples[name], "string", `${id}.${name}`);
      assert.ok(samples[name].length > 0, `${id}.${name}`);
    }
  }
});

test("samples: URLs absolutas del dominio y cero credenciales", () => {
  for (const id of ACCOUNT_EVENT_IDS) {
    const samples = sampleVariablesFor(id);
    for (const variable of allowlistFor(id)) {
      const value = samples[variable.name];
      assert.ok(!/password|secret|smtp/i.test(value), `${id}.${variable.name}`);
      if (variable.kind !== "url") continue;
      assert.ok(value.startsWith("https://"), `${id}.${variable.name}`);
      assert.ok(!/^https?:\/\/[^/]*@/.test(value), `${id}.${variable.name}`);
    }
  }
});

/** Los dos correos de pedido: mismo cuerpo editable, distinto bloque. */
const ORDER_EVENT_IDS: readonly EmailEventId[] = [
  "pedido.manual_pendiente",
  "pedido.automatico_listo",
];

function renderOrderDefault(id: EmailEventId): RenderedEmail {
  return renderedOrFail(
    renderEmail({
      eventId: id,
      ...defaultTemplateFor(id),
      variables: sampleVariablesFor(id),
      system: sampleOrderSystemBlock(),
      context: CONTEXT,
    }),
  );
}

test("AC-EM-07: los defaults de pedido renderizan con el bloque de sistema", () => {
  for (const id of ORDER_EVENT_IDS) {
    const result = renderOrderDefault(id);
    assert.ok(result.subject.length >= 1 && result.subject.length <= 200, id);
    assert.ok(result.subject.includes("PX-000123"), `${id}: código en asunto`);
    assert.ok(result.html.startsWith("<!doctype html>"), id);
    assert.ok(!result.html.includes("<script"), id);
    for (const fragment of [
      "PX-000123",
      "Suscripción mensual",
      "Recarga de prueba",
      "BOB 250.00",
      "BOB 150.00",
      "https://playnexstore.com/pedido/PRUEBA-NO-REAL",
      "https://playnexstore.com/soporte",
      "soporte@playnexstore.com",
    ]) {
      assert.ok(result.html.includes(fragment), `${id}: falta ${fragment}`);
    }
    assert.ok(result.text.includes("Suscripción mensual"), id);
    assert.ok(result.text.includes("Recarga de prueba"), id);
    assert.ok(result.text.includes("BOB 250.00"), id);
  }
});

test("AC-EM-19: el correo de pedido no muestra datos internos", () => {
  for (const id of ORDER_EVENT_IDS) {
    const result = renderOrderDefault(id);
    for (const forbidden of [
      "input_data",
      "failure_reason",
      "content_enc",
      "order_items",
      "00000000-",
    ]) {
      assert.ok(!result.html.includes(forbidden), `${id}: ${forbidden}`);
      assert.ok(!result.text.includes(forbidden), `${id}: ${forbidden}`);
    }
  }
});

test("AC-EM-07: el default de pedido no promete plazos ni usa {{orderUrl}}", () => {
  for (const id of ORDER_EVENT_IDS) {
    const { bodyText } = defaultTemplateFor(id);
    assert.ok(!bodyText.includes("{{orderUrl}}"), `${id}: CTA en el bloque`);
    assert.ok(!/\b24\s*h\b|24 horas/i.test(bodyText), `${id}: sin plazos`);
  }
});

