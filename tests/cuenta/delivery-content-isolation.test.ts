/**
 * AC-E19b / AC-P6b — Cuenta consume SOLO el `DeliveryContentPort` de Entrega.
 *
 * Assert estático (sin BD): `features/cuenta` no importa `entrega/infra` (keyring)
 * ni consulta `deliveries` por su cuenta. El reveal vive en Entrega; Cuenta solo
 * muestra lo que el puerto devuelve.
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { test } from "node:test";

const root = resolve(import.meta.dirname, "../..");
const CUENTA = join(root, "src/features/cuenta");

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const abs = join(dir, entry);
    if (statSync(abs).isDirectory()) return walk(abs);
    return /\.(ts|tsx)$/.test(abs) ? [abs] : [];
  });
}

test("features/cuenta no importa entrega/infra ni consulta deliveries", () => {
  const files = walk(CUENTA);
  assert.ok(files.length > 0, "features/cuenta debería tener archivos");

  const offenders: string[] = [];
  for (const file of files) {
    const text = readFileSync(file, "utf8");
    const name = relative(root, file);
    if (/from\s+["'][^"']*entrega\/infra[^"']*["']/.test(text)) {
      offenders.push(`${name}: importa entrega/infra`);
    }
    if (/entrega\/(infra|data)\//.test(text)) {
      offenders.push(`${name}: importa un interno de entrega (${"infra|data"})`);
    }
    if (/FROM\s+deliveries|JOIN\s+deliveries/i.test(text)) {
      offenders.push(`${name}: consulta deliveries`);
    }
    if (/content_enc/i.test(text)) {
      offenders.push(`${name}: toca content_enc`);
    }
  }

  assert.deepEqual(offenders, []);
});
