#!/usr/bin/env node
// contract-pin.mjs — reemplaza el gate cruzado de contrato cuando front y back viven en repos SEPARADOS.
// El FRONTEND pinea el contrato del backend (openapi.yaml / tipos) por hash en contracts.lock.json.
// Si el backend cambia el contrato, `check` sale rojo hasta que el front actualice el pin A PROPÓSITO
// (y regenere sus tipos). En monorepo NO hace falta: el gate ya ve ambos lados en el mismo diff.
//
// Uso:
//   node .cursor/scripts/sdd/contract-pin.mjs set <fuente> [nombre]   # pinear/actualizar
//   node .cursor/scripts/sdd/contract-pin.mjs check                   # verificar todos los pins (gate)
// <fuente>: ruta local (ej. ../BACKEND/openapi.yaml) o URL raw (ej. https://raw.githubusercontent.com/.../openapi.yaml)
// Sugerido como gate del recibo en el front (sdd.receipt.json):
//   "contract": "node .cursor/scripts/sdd/contract-pin.mjs check"
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { execSync } from "node:child_process";
import { join } from "node:path";

const ROOT = execSync("git rev-parse --show-toplevel", { encoding: "utf8" }).trim();
const LOCK = join(ROOT, ".cursor", "contracts.lock.json");
const sha = (buf) => createHash("sha256").update(buf).digest("hex").slice(0, 16);

async function fetchSource(srcArg) {
  if (/^https?:\/\//.test(srcArg)) {
    const r = await fetch(srcArg);
    if (!r.ok) throw new Error(`HTTP ${r.status} al bajar ${srcArg}`);
    return Buffer.from(await r.arrayBuffer());
  }
  const p = join(ROOT, srcArg);
  const real = existsSync(p) ? p : srcArg;
  if (!existsSync(real)) throw new Error(`no existe ${srcArg}`);
  return readFileSync(real);
}
const loadLock = () => (existsSync(LOCK) ? JSON.parse(readFileSync(LOCK, "utf8")) : { contracts: {} });

const [, , mode, srcArg, nameArg] = process.argv;
try {
  if (mode === "set") {
    if (!srcArg) throw new Error("uso: contract-pin.mjs set <fuente> [nombre]");
    const buf = await fetchSource(srcArg);
    const lock = loadLock();
    const name = nameArg ?? srcArg.split("/").pop();
    lock.contracts[name] = { source: srcArg, sha256: sha(buf), pinnedAt: new Date().toISOString().slice(0, 10) };
    writeFileSync(LOCK, JSON.stringify(lock, null, 2) + "\n");
    console.log(`✅ pineado ${name} (${lock.contracts[name].sha256}) — commiteá .cursor/contracts.lock.json y regenerá los tipos del cliente.`);
  } else if (mode === "check") {
    const lock = loadLock();
    const entries = Object.entries(lock.contracts ?? {});
    if (!entries.length) { console.log("ℹ sin contratos pineados (contracts.lock.json vacío) — nada que verificar."); process.exit(0); }
    let bad = 0;
    for (const [name, c] of entries) {
      const actual = sha(await fetchSource(c.source));
      if (actual !== c.sha256) {
        bad++;
        console.error(`✖ contrato "${name}" cambió en el backend (pin ${c.sha256} → actual ${actual}).`);
        console.error(`   El consumo de este front puede estar roto. Revisá el diff del contrato, ajustá el cliente y re-pineá:`);
        console.error(`   node .cursor/scripts/sdd/contract-pin.mjs set ${c.source} ${name}`);
      } else console.log(`✅ ${name} sin cambios (${c.sha256})`);
    }
    process.exit(bad ? 1 : 0);
  } else {
    console.error("uso: contract-pin.mjs <set <fuente> [nombre] | check>");
    process.exit(2);
  }
} catch (e) {
  console.error(`✖ ${e.message}`);
  process.exit(1);
}
