#!/usr/bin/env node
/**
 * Fija UNA clave en un archivo .env sin imprimir su valor.
 *
 * Uso:
 *   node scripts/env-set.mjs CLAVE --generate            # 64 hex aleatorios (crypto)
 *   node scripts/env-set.mjs CLAVE --value "texto"       # valor dado por el dev
 *   node scripts/env-set.mjs CLAVE --generate --file .env.local
 *   node scripts/env-set.mjs CLAVE --generate --force    # pisa un valor existente
 *
 * Reglas:
 * - Nunca imprime el valor (ni en stdout ni en errores): sólo confirma la operación.
 * - Si la clave ya existe con valor no vacío y no hay --force, no la pisa (exit 3).
 * - Crea el archivo si falta, preservando el resto de las líneas tal como están.
 */

import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, resolve } from "node:path";

const args = process.argv.slice(2);
const key = args[0];
const has = (flag) => args.includes(flag);
const valueOf = (flag) => {
  const index = args.indexOf(flag);
  return index >= 0 ? args[index + 1] : undefined;
};

function fail(message, exitCode = 1) {
  console.error(`env-set: ${message}`);
  process.exit(exitCode);
}

if (!key || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) {
  fail("uso: env-set.mjs CLAVE (--generate | --value VALOR) [--file RUTA] [--force]", 2);
}
const fileArg = valueOf("--file");
const target = fileArg ? (isAbsolute(fileArg) ? fileArg : resolve(process.cwd(), fileArg)) : resolve(process.cwd(), ".env.local");

let generated;
if (has("--generate")) {
  generated = randomBytes(32).toString("hex");
} else if (valueOf("--value") !== undefined) {
  generated = String(valueOf("--value"));
} else {
  fail("falta --generate o --value", 2);
}

const existing = existsSync(target) ? readFileSync(target, "utf8") : "";
const lineRe = new RegExp(`^${key}=(.*)$`, "m");
const match = existing.match(lineRe);
if (match && match[1].trim() !== "" && !has("--force")) {
  console.log(`env-set: ${key} ya tiene valor en ${basenameSafe(target)} — no lo pisa (usá --force para reemplazarlo)`);
  process.exit(3);
}

let next;
if (match) {
  next = existing.replace(lineRe, `${key}=${generated}`);
} else {
  const prefix = existing.length > 0 && !existing.endsWith("\n") ? "\n" : "";
  next = `${existing}${prefix}${key}=${generated}\n`;
}
mkdirSafe(target);
writeFileSync(target, next, { mode: existing ? undefined : 0o600 });

// Confirmación sin contenido: sólo que la clave quedó fijada y su longitud/hash parcial.
console.log(`env-set: ${key} fijada en ${basenameSafe(target)} (longitud ${generated.length}, sha256 ${createHash("sha256").update(generated).digest("hex").slice(0, 8)}…)`);

function basenameSafe(path) {
  return path.split(/[\\/]/).pop() ?? path;
}
function mkdirSafe(path) {
  mkdirSync(dirname(path), { recursive: true });
}
