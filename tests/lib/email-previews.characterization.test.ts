import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import test from "node:test";

/**
 * Previews de React Email alineados a los defaults (`src/lib/email/defaults.ts`).
 * Sustituye la caracterización de U-26: cada aserción de "estado actual" se
 * invierte porque el cambio está en la spec (AC-EM-04/07/19/23).
 *
 * Es un guard estático (lee los archivos como texto): no renderiza React Email,
 * así que corre en `test:email` sin dependencias de UI.
 */

const ROOT = new URL("../../", import.meta.url);
const EMAILS_DIR = new URL("emails/", ROOT);

function read(relativePath: string): string {
  return readFileSync(new URL(relativePath, ROOT), "utf8");
}

function previewFiles(dir = EMAILS_DIR, prefix = "emails"): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      files.push(...previewFiles(new URL(`${entry.name}/`, dir), `${prefix}/${entry.name}`));
    } else if (entry.name.endsWith(".tsx")) {
      files.push(`${prefix}/${entry.name}`);
    }
  }
  return files;
}

const ALL_EMAIL_FILES = previewFiles();
const PREVIEW_COMPONENTS = ALL_EMAIL_FILES.filter((file) =>
  file.startsWith("emails/components/"),
);
const ROOT_PREVIEWS = ALL_EMAIL_FILES.filter((file) => !file.includes("/components/"));

test("las previews no imprimen credenciales ni usan placeholders de soporte", () => {
  for (const file of ALL_EMAIL_FILES) {
    const source = read(file);
    for (const forbidden of [
      "field.value",
      "TU_NUMERO",
      "WHATSAPP_PHONE_NUMBER",
      "buildWhatsAppHref",
      "getOrderSupportWhatsAppHref",
    ]) {
      assert.ok(!source.includes(forbidden), `${file} no debe contener ${forbidden}`);
    }
  }

  assert.ok(!read("emails/credenciales-entrega-automatica.tsx").includes("credentials"));
});

test("las previews usan la moneda del pedido, no un USD forzado", () => {
  for (const file of ALL_EMAIL_FILES) {
    assert.ok(!read(file).includes('"USD"'), `${file} no debe forzar USD`);
  }
  assert.ok(read("emails/components/order-summary.tsx").includes("order.currency"));
  assert.ok(read("data/order-confirmation.ts").includes('currency: "BOB"'));
});

test("el footer no tiene links legales muertos ni año fijo", () => {
  const shell = read("emails/components/email-shell.tsx");
  assert.ok(!shell.includes("COPYRIGHT_YEAR"));
  assert.ok(!shell.includes('"#"'));
  assert.ok(!shell.includes("legalLinks"));
  assert.ok(!shell.includes("shopHomeMocks"));
  assert.ok(shell.includes("new Date().getFullYear()"));
  assert.ok(shell.includes("getSupportUrl()"));
  for (const file of ALL_EMAIL_FILES) {
    assert.ok(!read(file).includes("shopHomeMocks"), `${file} sin mocks de la home`);
    assert.ok(!read(file).includes('"#"'), `${file} sin href #`);
  }
});

test("las previews no prometen 24h ni hardcodean el pedido fuera de PreviewProps", () => {
  const manual = read("emails/pedido-entrega-manual-pendiente.tsx");
  assert.ok(!manual.includes("24h"));
  assert.ok(!manual.includes("PREVIEW_MANUAL_ORDER"));
  assert.ok(!manual.includes("PNX-2001"));
  assert.ok(manual.includes("PedidoEntregaManualPendiente.PreviewProps"));
  assert.ok(read("data/order-confirmation.ts").includes("PNX-2001"));
});

test("los componentes del correo no caen a localhost (los links viven en emails/lib)", () => {
  for (const file of [...ROOT_PREVIEWS, ...PREVIEW_COMPONENTS]) {
    assert.ok(!read(file).includes("localhost"), `${file} no debe hardcodear localhost`);
  }
});

test("el preview del evento automático existe y comparte la paleta canónica", () => {
  assert.ok(existsSync(new URL("emails/pedido-entrega-automatica-listo.tsx", ROOT)));
  const automatic = read("emails/pedido-entrega-automatica-listo.tsx");
  assert.ok(automatic.includes("PedidoEntregaAutomaticaListo.PreviewProps"));
  assert.ok(automatic.includes('orderConfirmationMocks.ordersById["pnx-1001"]'));

  const alias = read("emails/credenciales-entrega-automatica.tsx");
  assert.ok(alias.includes('export { default } from "./pedido-entrega-automatica-listo"'));

  assert.ok(
    read("emails/lib/email-brand.ts").includes('export { emailBrand } from "../../src/lib/email/brand"'),
  );
});
