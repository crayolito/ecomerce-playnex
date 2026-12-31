/**
 * Nivel 1 — AC-EM-01 (allowlist en render), AC-EM-02 (límites), AC-EM-03
 * (faltantes), AC-EM-04 (escape end-to-end), AC-EM-05 (URLs), AC-EM-06 (una
 * sola pasada) y AC-EM-07 (estructura HTML/texto/asunto y bloque de sistema).
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { renderEmail } from "../../src/lib/email/render.ts";
import type {
  OrderEmailSystemBlock,
  RenderInput,
  RenderResult,
} from "../../src/lib/email/types.ts";

const CONTEXT: RenderInput["context"] = {
  appUrl: "https://playnexstore.com",
  storeName: "PlaynexStore",
  supportEmail: "soporte@playnexstore.com",
  supportUrl: "https://playnexstore.com/soporte",
  year: 2026,
};

const VERIFY_VARIABLES = {
  fullName: "Ana Pérez",
  verifyUrl: "https://playnexstore.com/verificar-correo?token=PRUEBA-NO-REAL",
  expiresInHours: "24",
};

const ORDER_VARIABLES = {
  fullName: "Ana Pérez",
  orderCode: "PX-000123",
  orderTotal: "Bs 250,00",
  orderUrl: "https://playnexstore.com/pedido/PRUEBA-NO-REAL",
  supportUrl: "https://playnexstore.com/soporte",
};

const ORDER_SYSTEM: OrderEmailSystemBlock = {
  orderCode: "PX-000123",
  items: [
    {
      productTitle: "Streaming Familiar",
      variantName: "1 pantalla",
      quantity: 1,
      lineTotal: "Bs 150,00",
      statusLabel: "Listo",
      deliveryLabel: "Entrega automática",
    },
    {
      productTitle: "Recarga de saldo",
      variantName: "Estándar",
      quantity: 2,
      lineTotal: "Bs 100,00",
      statusLabel: "En preparación",
      deliveryLabel: "Entrega manual",
    },
  ],
  total: "Bs 250,00",
  orderUrl: "https://playnexstore.com/pedido/PRUEBA-NO-REAL",
  supportUrl: "https://playnexstore.com/soporte",
  supportEmail: "soporte@playnexstore.com",
};

function verifyInput(overrides: Partial<RenderInput> = {}): RenderInput {
  return {
    eventId: "cuenta.email_verify",
    subject: "Verifica tu email",
    bodyText: "Hola {{fullName}},\n\nVerifica tu email acá:\n{{verifyUrl}}",
    variables: VERIFY_VARIABLES,
    context: CONTEXT,
    ...overrides,
  };
}

function orderInput(overrides: Partial<RenderInput> = {}): RenderInput {
  return {
    eventId: "pedido.manual_pendiente",
    subject: "Estamos preparando tu pedido {{orderCode}}",
    bodyText: "Hola {{fullName}},\n\nEstamos preparando tu pedido {{orderCode}}.",
    variables: ORDER_VARIABLES,
    system: ORDER_SYSTEM,
    context: CONTEXT,
    ...overrides,
  };
}

function assertFailure(
  result: RenderResult,
  code: string,
  variable?: string,
): void {
  if (result.ok) assert.fail(`debía fallar con ${code}`);
  assert.equal(result.code, code);
  if (variable !== undefined) assert.equal(result.variable, variable);
  // Nunca se devuelve HTML/texto parcial cuando hay error.
  assert.deepEqual(Object.keys(result).sort(), variable === undefined ? ["code", "ok"] : ["code", "ok", "variable"]);
}

function assertSuccess(result: RenderResult) {
  if (!result.ok) assert.fail(`debía renderizar, falló con ${result.code}`);
  return result;
}

test("AC-EM-01: token fuera de la allowlist → UNKNOWN_VARIABLE sin HTML ni texto", () => {
  assertFailure(
    renderEmail(verifyInput({ bodyText: "Hola {{fullName}} {{noExiste}} {{verifyUrl}}" })),
    "UNKNOWN_VARIABLE",
    "noExiste",
  );
});

test("AC-EM-01: {{orderUrl}} en un evento de cuenta → UNKNOWN_VARIABLE", () => {
  assertFailure(
    renderEmail(
      verifyInput({ bodyText: "Hola {{fullName}} {{orderUrl}} {{verifyUrl}}" }),
    ),
    "UNKNOWN_VARIABLE",
    "orderUrl",
  );
});

test("AC-EM-02: el asunto se valida antes que el cuerpo", () => {
  assertFailure(
    renderEmail(verifyInput({ subject: "Hola\nMundo", bodyText: "   " })),
    "SUBJECT_INVALID",
  );
  assertFailure(renderEmail(verifyInput({ bodyText: "  \n\t " })), "EMPTY_TEMPLATE");
  assertFailure(
    renderEmail(verifyInput({ bodyText: `{{verifyUrl}} ${"a".repeat(20_000)}` })),
    "TEMPLATE_TOO_LONG",
  );
});

test("AC-EM-02: asunto 200 OK y 201 rechazado en el renderer", () => {
  assertSuccess(renderEmail(verifyInput({ subject: "a".repeat(200) })));
  assertFailure(
    renderEmail(verifyInput({ subject: "a".repeat(201) })),
    "SUBJECT_INVALID",
  );
});

test("AC-EM-03: variable usada sin valor → MISSING_VARIABLE", () => {
  assertFailure(
    renderEmail(
      verifyInput({ variables: { fullName: "Ana", expiresInHours: "24" } }),
    ),
    "MISSING_VARIABLE",
    "verifyUrl",
  );
});

test("AC-EM-03: falta la variable requerida en el cuerpo → MISSING_REQUIRED_IN_BODY", () => {
  assertFailure(
    renderEmail(verifyInput({ bodyText: "Hola {{fullName}}, revisá tu correo." })),
    "MISSING_REQUIRED_IN_BODY",
    "verifyUrl",
  );
  assertFailure(
    renderEmail({
      eventId: "pagos.refund_state",
      subject: "Actualización de tu reembolso",
      bodyText: "Pedido {{orderCode}}",
      variables: { orderCode: "PX-000123" },
      context: CONTEXT,
    }),
    "MISSING_REQUIRED_IN_BODY",
    "status",
  );
});

test("AC-EM-03: un pedido sin {{orderUrl}} en el cuerpo es válido (el CTA vive en el bloque)", () => {
  const result = assertSuccess(renderEmail(orderInput()));
  assert.ok(result.html.includes("Ver mi pedido"));
  assert.ok(result.text.includes("Ver mi pedido: https://playnexstore.com/pedido/PRUEBA-NO-REAL"));
});

test("AC-EM-06: una sola pasada — un valor no se re-expande", () => {
  const result = assertSuccess(
    renderEmail(
      orderInput({
        bodyText: "Pedido {{orderCode}} de {{fullName}}.",
        variables: { ...ORDER_VARIABLES, orderCode: "{{fullName}}" },
      }),
    ),
  );
  assert.ok(result.text.includes("Pedido {{fullName}} de Ana Pérez."));
  assert.ok(!result.text.includes("Pedido Ana Pérez"));
  assert.ok(result.html.includes("{{fullName}}"));
});

test("AC-EM-07: HTML con doctype, lang, shell, logo con alt, links con rel y footer sin #", () => {
  const result = assertSuccess(renderEmail(verifyInput()));
  const { html, text, subject } = result;

  assert.ok(html.startsWith("<!doctype html>"));
  assert.ok(html.includes('lang="es"'));
  assert.ok(html.includes('<meta charset="utf-8">'));
  assert.ok(html.includes("<img "));
  assert.ok(html.includes('alt="PlaynexStore"'));
  assert.ok(html.includes("https://playnexstore.com/brand/logo.jpeg"));
  assert.ok(
    html.includes(
      'href="https://playnexstore.com/verificar-correo?token=PRUEBA-NO-REAL" rel="noopener noreferrer"',
    ),
  );
  assert.ok(!html.includes("<script"));
  assert.ok(!html.includes("<style"));
  assert.ok(!html.includes('href="#"'));
  assert.ok(html.includes(`© ${CONTEXT.year} PlaynexStore`));
  assert.ok(
    html.includes(
      "Recibes este correo porque hiciste una compra o una acción en PlaynexStore.",
    ),
  );

  assert.equal(subject, "Verifica tu email");
  assert.ok(!text.includes("<p"));
  assert.ok(!text.includes("<a "));
  assert.ok(text.includes(VERIFY_VARIABLES.verifyUrl));
});

test("AC-EM-04: un fullName hostil sale escapado en HTML y literal en texto", () => {
  const hostile = `<script>alert(1)</script> & "comillas" 'simples'`;
  const result = assertSuccess(
    renderEmail(verifyInput({ variables: { ...VERIFY_VARIABLES, fullName: hostile } })),
  );

  assert.ok(result.html.includes("&lt;script&gt;alert(1)&lt;/script&gt;"));
  assert.ok(result.html.includes("&amp; &quot;comillas&quot; &#39;simples&#39;"));
  assert.ok(!result.html.includes("<script"));
  assert.ok(result.text.includes(hostile));
});

test("AC-EM-04: un cuerpo con HTML hostil se muestra como texto, nunca se interpreta", () => {
  const result = assertSuccess(
    renderEmail(
      verifyInput({
        bodyText: "Hola {{fullName}},\n\n<img src=x onerror=alert(1)>\n\n{{verifyUrl}}",
      }),
    ),
  );
  assert.ok(result.html.includes("&lt;img src=x onerror=alert(1)&gt;"));
  assert.ok(!result.html.includes("<img src=x"));
  assert.ok(!/<img[^>]*onerror/i.test(result.html));
});

test("AC-EM-05: URLs inválidas por variable → INVALID_URL / INVALID_VALUE / VALUE_TOO_LONG", () => {
  const cases: Array<[string, string]> = [
    ["javascript:alert(1)", "INVALID_URL"],
    ["data:text/html,<script>alert(1)</script>", "INVALID_URL"],
    ["http://usuario:clave@playnexstore.com/verificar", "INVALID_URL"],
    ["http://", "INVALID_URL"],
    ["https://playnexstore.com/con espacio", "INVALID_VALUE"],
    [`https://playnexstore.com/${"a".repeat(500)}`, "VALUE_TOO_LONG"],
  ];
  for (const [url, code] of cases) {
    assertFailure(
      renderEmail(
        verifyInput({ variables: { ...VERIFY_VARIABLES, verifyUrl: url } }),
      ),
      code,
      "verifyUrl",
    );
  }
});

test("AC-EM-05: http://localhost:3000 es una URL válida en dev", () => {
  assertSuccess(
    renderEmail(
      verifyInput({
        variables: {
          ...VERIFY_VARIABLES,
          verifyUrl: "http://localhost:3000/verificar-correo?token=PRUEBA",
        },
      }),
    ),
  );
});

test("AC-EM-02: un valor de texto sobre su límite → VALUE_TOO_LONG", () => {
  assertFailure(
    renderEmail(
      verifyInput({ variables: { ...VERIFY_VARIABLES, fullName: "a".repeat(81) } }),
    ),
    "VALUE_TOO_LONG",
    "fullName",
  );
});

test("AC-EM-07: asunto interpolado en una línea", () => {
  const result = assertSuccess(renderEmail(orderInput()));
  assert.equal(result.subject, "Estamos preparando tu pedido PX-000123");
});

test("AC-EM-07: el bloque de pedido trae código, ítems, total, CTA y soporte; sin internos", () => {
  const result = assertSuccess(renderEmail(orderInput()));
  const { html, text } = result;

  for (const expected of [
    "PX-000123",
    "Streaming Familiar",
    "1 pantalla",
    "Bs 150,00",
    "En preparación",
    "Entrega manual",
    "Total: <strong>Bs 250,00</strong>",
    "Ver mi pedido",
    "soporte@playnexstore.com",
  ]) {
    assert.ok(html.includes(expected), `HTML sin ${expected}`);
  }

  assert.ok(text.includes("Resumen del pedido"));
  assert.ok(text.includes("Pedido: PX-000123"));
  assert.ok(
    text.includes(
      "— Streaming Familiar — 1 pantalla ×1 — Bs 150,00 — Listo — Entrega automática",
    ),
  );
  assert.ok(text.includes("Total: Bs 250,00"));
  assert.ok(text.includes("Ver mi pedido: https://playnexstore.com/pedido/PRUEBA-NO-REAL"));

  for (const forbidden of [
    "input_data",
    "failure_reason",
    "content_enc",
    "order_id",
  ]) {
    assert.ok(!html.includes(forbidden), `HTML con ${forbidden}`);
    assert.ok(!text.includes(forbidden), `texto con ${forbidden}`);
  }
});

test("AC-EM-07: sin soporte configurado el bloque no rompe el contacto", () => {
  const result = assertSuccess(
    renderEmail(
      orderInput({
        system: { ...ORDER_SYSTEM, supportEmail: null },
        context: { ...CONTEXT, supportEmail: null },
      }),
    ),
  );
  assert.ok(result.html.includes("Centro de ayuda"));
  assert.ok(!result.html.includes("mailto:"));
  assert.ok(result.text.includes("Soporte: https://playnexstore.com/soporte"));
  assert.ok(!result.text.includes("(null)"));
});

test("un evento sin bloque de sistema no agrega el resumen de pedido", () => {
  const result = assertSuccess(renderEmail(verifyInput()));
  assert.ok(!result.html.includes("Resumen del pedido"));
  assert.ok(!result.text.includes("Resumen del pedido"));
});

test("AC-EM-01: una variable permitida pero no usada no se valida", () => {
  // `expiresInHours` está en la allowlist de cuenta.email_verify pero no aparece
  // en este cuerpo: un valor sobre su límite no debe romper el render.
  const result = assertSuccess(
    renderEmail(
      verifyInput({
        variables: { ...VERIFY_VARIABLES, expiresInHours: "12345678901" },
      }),
    ),
  );
  assert.ok(result.html.length > 0);
});

test("AC-EM-05: una URL de exactamente 500 caracteres (maxLength) es válida", () => {
  const base = "https://playnexstore.com/";
  const atLimit = base + "a".repeat(500 - base.length);
  assert.equal(atLimit.length, 500);

  assertSuccess(
    renderEmail(
      verifyInput({ variables: { ...VERIFY_VARIABLES, verifyUrl: atLimit } }),
    ),
  );
});

test("AC-EM-04/05: una variable de texto no se convierte en enlace", () => {
  const result = assertSuccess(renderEmail(verifyInput()));
  assert.ok(result.html.includes("Hola Ana Pérez"));
  assert.ok(!result.html.includes('<a href="Ana'));
});

test("AC-EM-07: párrafos separados por una o más líneas en blanco se separan en <p>", () => {
  const bodies = [
    "Hola {{fullName}},\n\nSegundo párrafo.\n\n{{verifyUrl}}",
    // Con espacios/tabs entre las dos líneas: sigue siendo un salto de párrafo.
    "Hola {{fullName}},\n \t\nSegundo párrafo.\n\n{{verifyUrl}}",
  ];
  for (const bodyText of bodies) {
    const result = assertSuccess(renderEmail(verifyInput({ bodyText })));
    const paragraphs = result.html.match(/<p style="margin:0 0 16px;/g) ?? [];
    assert.equal(paragraphs.length, 3, JSON.stringify(bodyText));
  }
});

test("AC-EM-07: el bloque de sistema solo sale en eventos de pedido y si hay system", () => {
  const accountWithSystem = assertSuccess(
    renderEmail(verifyInput({ system: ORDER_SYSTEM })),
  );
  assert.ok(!accountWithSystem.html.includes("Resumen del pedido"));
  assert.ok(!accountWithSystem.text.includes("Resumen del pedido"));

  const orderWithoutSystem = assertSuccess(
    renderEmail(orderInput({ system: undefined })),
  );
  assert.ok(!orderWithoutSystem.html.includes("Resumen del pedido"));
  assert.ok(!orderWithoutSystem.text.includes("Resumen del pedido"));
});

test("AC-EM-07: el texto plano recorta el cuerpo y no deja líneas vacías extra", () => {
  const result = assertSuccess(
    renderEmail(
      verifyInput({
        bodyText: "  Hola {{fullName}}.  \n\n{{verifyUrl}}  ",
      }),
    ),
  );
  assert.ok(result.text.startsWith("Hola Ana Pérez."));
  // Sin bloque de sistema no se inserta una parte vacía entre cuerpo y footer.
  assert.ok(!result.text.includes("\n\n\n"));
});


test("S7: a hidden variant leaves no dangling separator in HTML or text", () => {
  const [first, second] = ORDER_SYSTEM.items;
  const { html, text } = assertSuccess(
    renderEmail(orderInput({ system: { ...ORDER_SYSTEM, items: [{ ...first, hideVariant: true }, second] } })),
  );
  assert.ok(!html.includes("1 pantalla") && !text.includes("1 pantalla"));
  assert.ok(html.includes(">×1 · Listo · Entrega automática<"));
  assert.ok(text.includes("— Streaming Familiar ×1 — Bs 150,00 — Listo — Entrega automática"));
  assert.ok(html.includes(">Estándar · ×2 · "));
  assert.ok(text.includes("— Recarga de saldo — Estándar ×2 — "));
});
