/**
 * S14 — la verificación de correo deja de bloquear compra/cuenta en el flujo
 * web: sin banners ni badges que la exijan, y los endpoints de verificación
 * siguen existiendo sin romperse.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const read = (...parts: string[]): string => readFileSync(join(root, ...parts), "utf8");

test("S14: /cuenta y /cuenta/ajustes ya no renderizan banner de verificación", () => {
  const summary = read("src/app/(cuenta)", "cuenta", "page.tsx");
  const settings = read("src/app/(cuenta)", "cuenta", "ajustes", "page.tsx");
  for (const [name, source] of [
    ["resumen", summary],
    ["ajustes", settings],
  ] as const) {
    assert.equal(source.includes("VerifyEmailBanner"), false, name);
    assert.equal(source.includes("verify-email-banner"), false, name);
  }
  assert.equal(
    existsSync(join(root, "src/features/cuenta/components/verify-email-banner.tsx")),
    false,
    "el banner de aviso se elimina",
  );
});

test("S14: CuentaShell no muestra estado de correo sin verificar", () => {
  const shell = read("src/features/cuenta/components/cuenta-shell.tsx");
  assert.equal(shell.includes("Correo sin verificar"), false);
  assert.equal(shell.includes("emailVerified"), false);
  assert.match(shell, /AccountRoundAvatar/);
});

test("S14: vincular pedido no consulta EMAIL_NOT_VERIFIED", () => {
  const linkOrder = read("src/features/checkout/lib/link-order.ts");
  const orderAccess = read("src/features/checkout/lib/order-access.ts");
  for (const [name, source] of [
    ["link-order", linkOrder],
    ["order-access", orderAccess],
  ] as const) {
    assert.equal(source.includes("EMAIL_NOT_VERIFIED"), false, name);
    assert.equal(source.includes("emailVerified"), false, name);
  }
});

test("S14: las rutas/acciones de verificación de correo siguen presentes", () => {
  assert.equal(
    existsSync(join(root, "src/app/(auth)/verificar-correo/page.tsx")),
    true,
  );
  assert.equal(
    existsSync(join(root, "src/features/cuenta/components/verify-email-confirm.tsx")),
    true,
  );
  assert.equal(
    existsSync(join(root, "src/features/cuenta/application/email-verification.ts")),
    true,
  );
  const confirm = read(
    "src/features/cuenta/components/verify-email-confirm.tsx",
  );
  assert.match(confirm, /\/api\/account\/email-verification\/confirm/);
  assert.match(confirm, /Confirmar mi correo/);
});
