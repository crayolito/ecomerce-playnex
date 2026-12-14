/**
 * Nivel 1 — AC-EM-02 (límites), AC-EM-04 (escape) y AC-EM-05 (primitivas de URL).
 *
 * Tabla de bordes exactos: 200/201 del asunto, 20.000/20.001 del cuerpo,
 * 80/81 de un valor de texto y la gramática de tokens.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  assertHttpUrl,
  escapeHtml,
  replaceTemplateTokens,
  sanitizeTextValue,
  scanTemplateTokens,
  validateBody,
  validateSubject,
} from "../../src/lib/email/validate.ts";

test("escapeHtml escapa & < > \" ' y no re-escapa el resultado de &", () => {
  assert.equal(
    escapeHtml(`<script>alert("x") & 'y'</script>`),
    "&lt;script&gt;alert(&quot;x&quot;) &amp; &#39;y&#39;&lt;/script&gt;",
  );
  // `&` se escapa primero: si se invierte el orden este casos sale `&lt;` (mal).
  assert.equal(escapeHtml("&lt;"), "&amp;lt;");
  // Un token no se toca: el escape no altera la gramática.
  assert.equal(escapeHtml("{{verifyUrl}}"), "{{verifyUrl}}");
});

test("assertHttpUrl acepta http(s) y rechaza javascript:, data:, userinfo y host vacío", () => {
  const valid = [
    "https://playnexstore.com/verificar-correo?token=abc",
    "http://localhost:3000/pedido/PRUEBA-NO-REAL",
    "https://playnexstore.com",
  ];
  for (const value of valid) assert.equal(assertHttpUrl(value), true, value);

  const invalid = [
    "javascript:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "http://user:pass@playnexstore.com/",
    "http://usuario@playnexstore.com/",
    "http://:pass@playnexstore.com/",
    "http://",
    "https://",
    "ftp://playnexstore.com/archivo",
    "playnexstore.com/sin-protocolo",
    "https://playnexstore.com/con espacio",
    "",
  ];
  for (const value of invalid) assert.equal(assertHttpUrl(value), false, value);
});

test("sanitizeTextValue recorta, colapsa saltos y quita NUL", () => {
  assert.deepEqual(sanitizeTextValue("  Ana  ", 80), {
    ok: true,
    value: "Ana",
  });
  assert.deepEqual(sanitizeTextValue("Ana\nPérez", 80), {
    ok: true,
    value: "Ana Pérez",
  });
  assert.deepEqual(sanitizeTextValue("Ana\r\nPérez", 80), {
    ok: true,
    value: "Ana Pérez",
  });
  assert.deepEqual(sanitizeTextValue("Ana\u0000Pérez", 80), {
    ok: true,
    value: "AnaPérez",
  });
});

test("sanitizeTextValue respeta el borde 80 / 81", () => {
  assert.deepEqual(sanitizeTextValue("a".repeat(80), 80), {
    ok: true,
    value: "a".repeat(80),
  });
  assert.deepEqual(sanitizeTextValue("a".repeat(81), 80), {
    ok: false,
    code: "VALUE_TOO_LONG",
  });
  // El límite se mide después del trim: 80 + espacios no lo supera.
  assert.equal(sanitizeTextValue(`  ${"a".repeat(80)}  `, 80).ok, true);
});

test("scanTemplateTokens devuelve nombres únicos en orden, asunto primero", () => {
  assert.deepEqual(
    scanTemplateTokens("Hola {{fullName}}", "Ver {{verifyUrl}} o {{fullName}}"),
    ["fullName", "verifyUrl"],
  );
  assert.deepEqual(scanTemplateTokens("", "{{b}} {{a}} {{b}}"), ["b", "a"]);
  // Espacios internos permitidos por la gramática.
  assert.deepEqual(scanTemplateTokens("{{ fullName }}", ""), ["fullName"]);
});

test("scanTemplateTokens ignora lo que no es un token válido", () => {
  assert.deepEqual(scanTemplateTokens("{{}}", ""), []);
  assert.deepEqual(scanTemplateTokens("{{ nombre con espacios }}", ""), []);
  assert.deepEqual(scanTemplateTokens("{{a-b}}", ""), []);
  assert.deepEqual(scanTemplateTokens("{{1numero}}", ""), []);
  // `{{` sin cierre es texto: no es token y no hace fallar nada.
  assert.deepEqual(scanTemplateTokens("{{verifyUrl", ""), []);
  assert.deepEqual(scanTemplateTokens("", "precio {{orderCode} x"), []);
});

test("replaceTemplateTokens sustituye en una pasada y no re-escanea el valor", () => {
  const values = new Map([
    ["fullName", "Ana"],
    ["orderCode", "{{fullName}}"],
  ]);
  const output = replaceTemplateTokens(
    "Hola {{fullName}}, pedido {{orderCode}}",
    (name, match) => values.get(name) ?? match,
  );
  assert.equal(output, "Hola Ana, pedido {{fullName}}");
});

test("validateSubject: vacío, CR/LF y el borde 200/201", () => {
  assert.equal(validateSubject(""), "SUBJECT_INVALID");
  assert.equal(validateSubject("   "), "SUBJECT_INVALID");
  assert.equal(validateSubject("Hola\nMundo"), "SUBJECT_INVALID");
  assert.equal(validateSubject("Hola\rMundo"), "SUBJECT_INVALID");
  assert.equal(validateSubject("Hola"), null);
  assert.equal(validateSubject("a".repeat(200)), null);
  assert.equal(validateSubject("a".repeat(201)), "SUBJECT_INVALID");
  // El límite se mide sobre el asunto recortado: espacios de sobra no lo invalidan.
  assert.equal(validateSubject(`${"a".repeat(200)}   `), null);
  assert.equal(validateSubject(`   ${"a".repeat(201)}`), "SUBJECT_INVALID");
});

test("validateBody: vacío/whitespace y el borde 20.000/20.001", () => {
  assert.equal(validateBody(""), "EMPTY_TEMPLATE");
  assert.equal(validateBody("  \n\t "), "EMPTY_TEMPLATE");
  assert.equal(validateBody("Hola"), null);
  assert.equal(validateBody("a".repeat(20_000)), null);
  assert.equal(validateBody("a".repeat(20_001)), "TEMPLATE_TOO_LONG");
});
