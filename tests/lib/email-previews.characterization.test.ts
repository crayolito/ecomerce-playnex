import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";

/**
 * Caracterización estática de los previews de React Email (`emails/**`), hoy sin
 * tests. Lee los archivos como texto (no renderiza React Email) y fija el estado
 * actual: credenciales impresas, `TU_NUMERO`, USD fijo, links legales `#`, año
 * fijo, `localhost` silencioso, "24h" y mocks fuera de `PreviewProps`.
 *
 * U-27 invierte cada aserción porque el cambio está en la spec (AC-EM-04/07/19/
 * 23); no se borra el test, se reemplaza la aserción por la nueva verdad.
 */

const ROOT = new URL("../../", import.meta.url);

function read(relativePath: string): string {
  return readFileSync(new URL(relativePath, ROOT), "utf8");
}

const CREDENTIALS_PREVIEW = "emails/credenciales-entrega-automatica.tsx";
const MANUAL_PREVIEW = "emails/pedido-entrega-manual-pendiente.tsx";
const SHELL = "emails/components/email-shell.tsx";
const ORDER_SUMMARY = "emails/components/order-summary.tsx";
const LINKS = "emails/lib/email-links.ts";

test("caracterización: el preview automático imprime las credenciales en claro", () => {
  const source = read(CREDENTIALS_PREVIEW);
  assert.ok(
    source.includes("(item.credentials ?? []).map"),
    "el preview recorre las credenciales del ítem",
  );
  assert.ok(source.includes("{field.value}"), "imprime field.value en el cuerpo");
});

test("caracterización: el CTA de soporte usa el placeholder de WhatsApp", () => {
  const links = read(LINKS);
  assert.ok(links.includes("getOrderSupportWhatsAppHref"));
  assert.ok(links.includes("WHATSAPP_PHONE_NUMBER"));
  assert.ok(links.includes("buildWhatsAppHref"));
  assert.ok(
    read("data/support.ts").includes('WHATSAPP_PHONE_NUMBER = "TU_NUMERO"'),
    "el placeholder vive en data/support.ts",
  );
});

test("caracterización: el resumen formatea el total en USD fijo", () => {
  const summary = read(ORDER_SUMMARY);
  assert.ok(summary.includes('formatVariantPrice(order.totalCents, "USD")'));
});

test("caracterización: el shell fija el año y usa links legales muertos", () => {
  const shell = read(SHELL);
  assert.ok(shell.includes("const COPYRIGHT_YEAR = 2026;"));
  assert.ok(shell.includes("{COPYRIGHT_YEAR}"));
  assert.ok(shell.includes("shopHomeMocks"), "importa el mock de la home");
  assert.ok(shell.includes('?? "#"'), "cae a # cuando el mock no trae URL");
});

test("caracterización: los links del correo caen a localhost sin la variable", () => {
  assert.ok(read(LINKS).includes('const FALLBACK_APP_URL = "http://localhost:3000";'));
});

test("caracterización: el preview manual promete 24h y hardcodea el pedido", () => {
  const manual = read(MANUAL_PREVIEW);
  assert.ok(manual.includes("normalmente en menos de 24h"));
  assert.ok(manual.includes('numero: "PNX-2001"'));
  assert.ok(manual.includes("const PREVIEW_MANUAL_ORDER"));
});

test("caracterización: el shell usa shopHomeMocks fuera de PreviewProps", () => {
  const shell = read(SHELL);
  assert.ok(shell.includes("shopHomeMocks"));
  assert.ok(!shell.includes("PreviewProps"));
});

test("caracterización: hoy solo existen dos previews y el evento automático no tiene", () => {
  assert.ok(existsSync(new URL(CREDENTIALS_PREVIEW, ROOT)));
  assert.ok(existsSync(new URL(MANUAL_PREVIEW, ROOT)));
  assert.ok(
    !existsSync(new URL("emails/pedido-entrega-automatica-listo.tsx", ROOT)),
    "el preview del evento pedido.automatico_listo todavía no existe",
  );
});
