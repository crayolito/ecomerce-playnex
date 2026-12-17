/**
 * Nivel 2 — U-24: pantalla `/admin/plantillas-email`.
 *
 * Cubre AC-EM-04 (la preview no ejecuta scripts: `sandbox=""` sin
 * `allow-scripts`, sin inyección de HTML crudo), AC-EM-11 (redirect por rol
 * en la página), AC-EM-12 (preview isomorfa con el mismo renderer, sin llamada
 * al servidor, 8 eventos, error inline sin `srcDoc`) y accesibilidad base
 * (`aria-live`, `role="alert"`, `label` real, foco visible, `aria-pressed`).
 *
 * La parte estática lee los archivos como texto (el repo no monta un DOM en
 * tests); la parte de comportamiento ejercita el helper puro de preview.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  buildTemplatePreview,
  templateErrorMessage,
} from "../../src/features/admin/lib/email-template-preview.ts";
import { defaultTemplateFor } from "../../src/lib/email/defaults.ts";
import { EMAIL_EVENT_IDS } from "../../src/lib/email/types.ts";

const ROOT = new URL("../../", import.meta.url);
const read = (path: string): string => readFileSync(new URL(path, ROOT), "utf8");

const VIEW = read("src/features/admin/components/admin-email-templates-view.tsx");
const PAGE = read("src/app/(admin)/admin/plantillas-email/page.tsx");
const PREVIEW = read("src/features/admin/lib/email-template-preview.ts");

test("la página resuelve sesión y rol en servidor antes de renderizar", () => {
  assert.match(PAGE, /getSession/, "la página debe llamar getSession");
  assert.match(PAGE, /redirect\("\/login"\)/, "sin sesión → /login");
  assert.match(PAGE, /redirect\("\/"\)/, "no-admin → /");
  assert.match(PAGE, /if \(session\.role !== "admin"\)/, "rol admin verificado en servidor");
  assert.match(PAGE, /listEmailTemplates\(/, "la lista sale del caso de uso con authz");
  assert.match(PAGE, /readEmailTemplate\(/, "el detalle efectivo sale del caso de uso con authz");
  assert.match(PAGE, /AdminEmailTemplatesView/, "la página compone la vista cliente");
  assert.match(PAGE, /correlationId/, "el error de carga muestra la referencia");
});

test("la vista muestra solo los 4 eventos comerciales del registro (S4)", () => {
  assert.equal(EMAIL_EVENT_IDS.length, 8);
  const visible = [
    "cuenta.password_reset",
    "pagos.refund_state",
    "pedido.manual_pendiente",
    "pedido.automatico_listo",
  ] as const;
  assert.match(VIEW, /VISIBLE_EVENT_IDS\.map/, "la lista itera los eventos visibles");
  const listBlock = VIEW.slice(
    VIEW.indexOf("const VISIBLE_EVENT_IDS"),
    VIEW.indexOf("const CHANGE_KIND_LABELS"),
  );
  for (const eventId of visible) {
    assert.ok(listBlock.includes(`"${eventId}"`), `falta el evento visible ${eventId}`);
  }
  for (const hidden of [
    "cuenta.email_verify",
    "cuenta.account_exists",
    "cuenta.google_only",
    "seguridad.payment_config_changed",
  ]) {
    assert.ok(!listBlock.includes(`"${hidden}"`), `el evento ${hidden} no debe listarse en UI`);
  }
  const labels = VIEW.slice(VIEW.indexOf("const EVENT_LABELS"), VIEW.indexOf("const VISIBLE_EVENT_IDS"));
  for (const eventId of EMAIL_EVENT_IDS) {
    assert.ok(labels.includes(`"${eventId}"`), `falta la etiqueta de ${eventId}`);
  }
});

test("la preview es el mismo renderer isomorfo y no consulta al servidor", () => {
  assert.match(PREVIEW, /import \{ renderEmail \} from "\.\.\/\.\.\/\.\.\/lib\/email\/render"/);
  assert.match(PREVIEW, /sampleVariablesFor/, "la preview usa las muestras deterministas");
  assert.match(PREVIEW, /sampleOrderSystemBlock/, "el bloque de pedido también es de muestra");
  assert.match(VIEW, /buildTemplatePreview\(\{/, "la vista delega el render en el helper");
  assert.doesNotMatch(VIEW, /\bfetch\(/, "la preview no hace llamadas de red");
});

test("el iframe de la preview está en sandbox vacío (sin allow-scripts)", () => {
  const start = VIEW.indexOf("<iframe");
  assert.notEqual(start, -1, "la vista debe montar el iframe de preview");
  const iframe = VIEW.slice(start, VIEW.indexOf("/>", start) + 2);
  assert.match(iframe, /title="Vista previa"/);
  assert.match(iframe, /sandbox=""/);
  assert.match(iframe, /srcDoc=\{preview\.html\}/);
  assert.doesNotMatch(iframe, /allow-scripts/, "sandbox con scripts rompería AC-EM-04");
  // El único puente de HTML crudo de React es el prop `__html`; acá no debe existir.
  assert.doesNotMatch(VIEW, /__html/, "el HTML nunca se inyecta");
  assert.doesNotMatch(PAGE, /__html/);
});

test("errores y estados de UI: inline, rol alert, reintento y vacío", () => {
  assert.match(VIEW, /role="alert"/, "los errores se anuncian");
  assert.match(VIEW, /aria-invalid=\{subjectError !== null\}/);
  assert.match(VIEW, /aria-invalid=\{bodyError !== null\}/);
  assert.match(VIEW, /retryAfterSec/, "RATE_LIMITED muestra cuándo reintentar");
  assert.match(VIEW, /Sin plantillas/, "estado vacío/fallback");
  assert.match(VIEW, /Sin versiones publicadas todavía/);
  assert.match(VIEW, /disabled=\{pending \|\| !preview\.ok \|\| !dirty\}/, "publicar exige cambios válidos");
});

test("accesibilidad: labels reales, aria-live para la prueba y foco visible", () => {
  assert.match(VIEW, /ConfigField/, "asunto y cuerpo usan el campo con label real");
  assert.match(VIEW, /aria-live="polite"/, "el resultado de la prueba se anuncia sin robar foco");
  assert.match(VIEW, /aria-pressed=\{active\}/, "el evento seleccionado se expone como toggle");
  assert.match(VIEW, /focus-visible:outline/, "foco visible en controles interactivos");
  assert.match(VIEW, /aria-label=\{`Copiar la variable/, "el botón copiar tiene nombre accesible");
});

test("los flujos de escritura usan las server actions y nunca mandan destinatario", () => {
  assert.match(VIEW, /publishTemplateAction\(/);
  assert.match(VIEW, /resetTemplateAction\(/);
  assert.match(VIEW, /readVersionAction\(/);
  assert.match(VIEW, /sendTestEmailAction\(/);
  assert.doesNotMatch(VIEW, /\bto:\s/, "el destinatario lo resuelve el servidor");
  assert.match(VIEW, /source === "default"/, "restablecer deshabilitado si ya es default");
  assert.match(VIEW, /¿Restablecer/, "restablecer pide confirmación explícita");
  assert.match(VIEW, /expectedVersion: detail\.version/, "publicar/reset envían la versión leída");
});

test("el cliente no importa módulos server-only", () => {
  assert.doesNotMatch(VIEW, /from "server-only"|import "server-only"/);
  assert.doesNotMatch(VIEW, /features\/admin\/data\//, "la vista no toca el pool ni la data layer");
});

test("preview válida: HTML con muestras, sin scripts y con bloque de sistema", () => {
  const fallback = defaultTemplateFor("cuenta.email_verify");
  const result = buildTemplatePreview({
    eventId: "cuenta.email_verify",
    subject: fallback.subject,
    bodyText: fallback.bodyText,
    appUrl: "https://playnexstore.com",
    year: 2026,
  });
  assert.ok(result.ok);
  assert.doesNotMatch(result.html, /<script/i, "el cuerpo no genera scripts");
  assert.match(result.html, /Ana Pérez/, "usa la muestra de fullName");
  assert.match(result.html, /PRUEBA-NO-REAL/, "usa el token de mentira, no uno real");
  assert.match(result.text, /PlayNexStore/, "el texto plano incluye el footer");
});

test("un error del renderer no produce HTML (la vista no arma srcDoc)", () => {
  const result = buildTemplatePreview({
    eventId: "cuenta.email_verify",
    subject: "Verificá tu email",
    bodyText: "Hola {{orderCode}}",
    appUrl: "https://playnexstore.com",
    year: 2026,
  });
  assert.equal(result.ok, false);
  assert.equal("html" in result, false, "sin html no hay srcDoc");
  if (result.ok) return;
  assert.equal(result.code, "UNKNOWN_VARIABLE");
  assert.match(templateErrorMessage(result), /\{\{orderCode\}\}/);
});

test("asunto inválido tampoco produce HTML", () => {
  const fallback = defaultTemplateFor("cuenta.email_verify");
  const result = buildTemplatePreview({
    eventId: "cuenta.email_verify",
    subject: "",
    bodyText: fallback.bodyText,
    appUrl: "https://playnexstore.com",
    year: 2026,
  });
  assert.equal(result.ok, false);
  if (result.ok) return;
  assert.equal(result.code, "SUBJECT_INVALID");
  assert.match(templateErrorMessage(result), /asunto/i);
});
