#!/usr/bin/env node
/**
 * Compara dos reportes JSON de Stryker (recorte de equivalencia).
 * Falla (exit 1) si algún mutante Killed|Timeout en "old" pasa a Survived en "2phase".
 * Timeout ↔ Killed es OK. Survived → Killed/Timeout es OK.
 */
import { readFileSync, writeFileSync } from "node:fs";

const oldPath = process.argv[2] ?? "reports/mutation/equiv-old.json";
const newPath = process.argv[3] ?? "reports/mutation/equiv-2phase.json";
const outMd = process.argv[4] ?? "reports/mutation/equiv-comparison.md";

function load(path) {
  return JSON.parse(readFileSync(path, "utf8"));
}

/** Clave estable entre corridas: archivo + rango + mutador + reemplazo (NO id). */
function keyOf(file, m) {
  const start = m.location?.start ?? {};
  const end = m.location?.end ?? {};
  return [
    file,
    start.line ?? "?",
    start.column ?? "?",
    end.line ?? "?",
    end.column ?? "?",
    m.mutatorName ?? m.mutator ?? "?",
    String(m.replacement ?? ""),
  ].join("|");
}

function indexReport(report) {
  const map = new Map();
  const files = report.files ?? {};
  for (const [file, meta] of Object.entries(files)) {
    for (const m of meta.mutants ?? []) {
      map.set(keyOf(file, m), {
        file,
        status: m.status,
        mutatorName: m.mutatorName,
        location: m.location,
        replacement: m.replacement,
      });
    }
  }
  return map;
}

const oldMap = indexReport(load(oldPath));
const newMap = indexReport(load(newPath));

const regressions = [];
const timeoutKilledFlips = [];
const improvements = [];
const missingInNew = [];

for (const [key, old] of oldMap) {
  const neu = newMap.get(key);
  if (!neu) {
    missingInNew.push(old);
    continue;
  }
  const o = old.status;
  const n = neu.status;
  if ((o === "Killed" || o === "Timeout") && n === "Survived") {
    regressions.push({ old, neu });
  } else if (
    (o === "Timeout" && n === "Killed") ||
    (o === "Killed" && n === "Timeout")
  ) {
    timeoutKilledFlips.push({ old, neu });
  } else if (o === "Survived" && (n === "Killed" || n === "Timeout")) {
    improvements.push({ old, neu });
  }
}

const pass = regressions.length === 0 && missingInNew.length === 0;
const lines = [
  `# Equivalencia old vs 2phase`,
  ``,
  `- old: \`${oldPath}\``,
  `- 2phase: \`${newPath}\``,
  `- resultado: **${pass ? "PASS" : "FAIL"}**`,
  `- mutantes old: ${oldMap.size}`,
  `- mutantes 2phase: ${newMap.size}`,
  `- regresiones (Killed|Timeout → Survived): ${regressions.length}`,
  `- flips Timeout↔Killed (OK): ${timeoutKilledFlips.length}`,
  `- mejoras Survived → Killed/Timeout: ${improvements.length}`,
  `- faltan en 2phase: ${missingInNew.length}`,
  ``,
];

if (regressions.length) {
  lines.push(`## Regresiones`);
  for (const { old, neu } of regressions) {
    lines.push(
      `- \`${old.file}:${old.location?.start?.line}:${old.location?.start?.column}\` ${old.mutatorName}: ${old.status} → ${neu.status}`,
    );
  }
  lines.push(``);
}

if (missingInNew.length) {
  lines.push(`## Faltan en 2phase (keys distintas / mutate distinto)`);
  for (const m of missingInNew.slice(0, 50)) {
    lines.push(
      `- \`${m.file}:${m.location?.start?.line}\` ${m.mutatorName} (${m.status})`,
    );
  }
  lines.push(``);
}

writeFileSync(outMd, lines.join("\n"));
console.log(lines.join("\n"));
process.exit(pass ? 0 : 1);
