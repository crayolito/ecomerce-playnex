import assert from "node:assert/strict";
import test from "node:test";
import { defaultTemplateFor } from "../../src/lib/email/defaults";
import { allowlistFor } from "../../src/lib/email/events";
import { renderEmail } from "../../src/lib/email/render";
import { sampleVariablesFor } from "../../src/lib/email/samples";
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
