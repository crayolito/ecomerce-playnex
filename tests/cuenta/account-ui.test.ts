import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { formatBobAmount } from "../../src/features/cuenta/lib/format-bob";
import {
  fulfillmentStatusLabel,
  orderStatusLabel,
} from "../../src/features/cuenta/lib/status-labels";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const cuentaApp = join(root, "src/app/(cuenta)");

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...walk(full));
    else if (full.endsWith(".tsx") || full.endsWith(".ts")) out.push(full);
  }
  return out;
}

test("formatBobAmount: numeric text a BOB sin floats", () => {
  assert.equal(formatBobAmount("0.00"), "Bs 0,00");
  assert.equal(formatBobAmount("1234.5"), "Bs 1.234,50");
  assert.equal(formatBobAmount("1000000.05"), "Bs 1.000.000,05");
  assert.equal(formatBobAmount("-25.10"), "Bs -25,10");
  assert.equal(formatBobAmount("raro"), "Bs raro");
});

test("etiquetas de estado conservan el valor crudo si no se conoce", () => {
  assert.equal(orderStatusLabel("completed"), "Completado");
  assert.equal(orderStatusLabel("nuevo_estado"), "nuevo_estado");
  assert.equal(fulfillmentStatusLabel("delivered"), "Entregado");
  assert.equal(fulfillmentStatusLabel("x"), "x");
});

test("AC-P10: /cuenta deja de alimentarse de data/account y sin 2FA/avatar/recarga", () => {
  const files = walk(cuentaApp);
  assert.ok(files.length > 0);
  for (const file of files) {
    const source = readFileSync(file, "utf8");
    assert.equal(
      source.includes("data/account"),
      false,
      `${file} no debe importar data/account`,
    );
    assert.equal(
      source.includes("twoFactorEnabled"),
      false,
      `${file} no debe referenciar 2FA`,
    );
    assert.equal(
      source.includes("avatarUrl"),
      false,
      `${file} no debe referenciar avatar`,
    );
  }
});

test("AC-P7: la billetera no ofrece recarga", () => {
  const source = readFileSync(join(cuentaApp, "cuenta/billetera/page.tsx"), "utf8");
  assert.equal(source.includes("denominationsCentavos"), false);
  assert.equal(/>\s*Recargar\s*</.test(source), false);
  assert.equal(source.includes("<input"), false);
});
