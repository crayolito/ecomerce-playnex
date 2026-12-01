#!/usr/bin/env node
// read-proof.mjs — "prueba de lectura" de las reglas bajo demanda. Cero dependencias.
//
// Problema que resuelve: una regla que no está siempre en contexto puede no cargarse, y nadie se entera.
// Cada regla listada en .cursor/sdd.readproof.json termina con una línea "Código de lectura: xxxxxxxx",
// derivada del hash de su contenido. El agente que la lee copia en su artefacto "Lectura: <ruta> <código>".
// El gate compara: código ausente o viejo = el agente no leyó (o leyó una versión anterior) → rebota.
// Límite honesto: prueba que el archivo se ABRIÓ entero (el código está al final), no que se entendió.
//
// Uso:
//   node .cursor/scripts/sdd/read-proof.mjs stamp   # reescribe el código de cada regla listada (tras editarla)
//   node .cursor/scripts/sdd/read-proof.mjs check   # exit 1 si algún código está desactualizado
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";

export const KIT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const CODE_RE = /^Código de lectura:\s*([0-9a-f]{8})\s*$/m;
const lf = (s) => s.replace(/\r\n?/g, "\n");

export function contentCode(text) {
  const body = lf(text).split("\n").filter((l) => !/^Código de lectura:/.test(l)).join("\n").trim();
  return createHash("sha256").update(body).digest("hex").slice(0, 8);
}
export function stampedCode(text) { return lf(text).match(CODE_RE)?.[1] ?? null; }
export function loadConfig(kit = KIT) {
  const p = join(kit, "sdd.readproof.json");
  return existsSync(p) ? JSON.parse(readFileSync(p, "utf8")) : { required: {} };
}
export function ruleFiles(cfg) { return [...new Set(Object.values(cfg.required ?? {}).flat())]; }

// Devuelve lista de problemas (strings) para un artefacto: faltantes o códigos viejos.
export function checkArtifact(artifactName, artifactText, kit = KIT, cfg = loadConfig(kit)) {
  const needed = cfg.required?.[artifactName] ?? [];
  const cited = new Map();
  for (const m of lf(artifactText ?? "").matchAll(/^Lectura:\s*`?([^\s`]+)`?\s+([0-9a-f]{8})\s*$/gm)) cited.set(m[1].replace(/^\.cursor\//, ""), m[2]);
  const problems = [];
  for (const rel of needed) {
    const path = join(kit, rel);
    if (!existsSync(path)) { problems.push(`regla listada no existe: .cursor/${rel}`); continue; }
    const current = contentCode(readFileSync(path, "utf8"));
    const got = cited.get(rel);
    if (!got) problems.push(`falta "Lectura: .cursor/${rel} <código>" (el agente no leyó esa regla)`);
    else if (got !== current) problems.push(`código viejo para .cursor/${rel} (${got} ≠ ${current}): la regla cambió, hay que releerla`);
  }
  return problems;
}

function stamp(kit = KIT) {
  for (const rel of ruleFiles(loadConfig(kit))) {
    const p = join(kit, rel);
    const raw = lf(readFileSync(p, "utf8"));
    const kept = raw.split("\n").filter((l) => !/^Código de lectura:/.test(l));
    while (kept.length && kept[kept.length - 1].trim() === "") kept.pop();
    const body = kept.join("\n");
    writeFileSync(p, `${body}\n\nCódigo de lectura: ${contentCode(body)}\n`);
    console.log(`✓ .cursor/${rel}  ${contentCode(body)}`);
  }
}
function check(kit = KIT) {
  let bad = 0;
  for (const rel of ruleFiles(loadConfig(kit))) {
    const t = readFileSync(join(kit, rel), "utf8");
    if (stampedCode(t) !== contentCode(t)) { bad++; console.error(`✖ .cursor/${rel}: código de lectura desactualizado → node .cursor/scripts/sdd/read-proof.mjs stamp`); }
  }
  if (bad) process.exit(1);
  console.log("✓ códigos de lectura al día");
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const cmd = process.argv[2];
  if (cmd === "stamp") stamp();
  else if (cmd === "check") check();
  else { console.error("uso: read-proof.mjs <stamp|check>"); process.exit(2); }
}
