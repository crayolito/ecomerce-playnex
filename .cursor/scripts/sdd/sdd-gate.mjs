#!/usr/bin/env node
// sdd-gate.mjs — gate determinista del SDD. Cero dependencias.
//
// Uso (hooks):
//   node .cursor/scripts/sdd/sdd-gate.mjs pre-commit          # sobre el índice (staged)
//   node .cursor/scripts/sdd/sdd-gate.mjs pre-push < stdin    # sobre el rango que se pushea
//   node .cursor/scripts/sdd/sdd-gate.mjs post-commit         # registra bypass si el pre-commit no corrió
//
// Qué hace:
// Convive con check-receipt.mjs (recibo + 400 líneas): este gate decide SI hace falta spec;
// el recibo decide si lo que se commitea fue verificado. Los dos corren en pre-commit.
//
//   1. Ruteo por señal del diff (no por juicio del agente): si el diff toca un path o patrón
//      de .cursor/sdd.paths.json, exige specs/<feature>/explore.md + spec.md.
//   2. Checkpoint verificable: spec.md debe tener "Aprobado por dev: <fecha>" y una sección
//      "## Paths en scope" cuyos globs cubran cada archivo disparador.
//   2b. Prueba de lectura: explore.md y spec.md citan "Lectura: <regla> <código>" de las reglas
//      bajo demanda de .cursor/sdd.readproof.json; código ausente o viejo = no la leyó (read-proof.mjs).
//   3. Bypass con rastro: post-commit compara HEAD^{tree} con .sdd/receipt.json.tree;
//      si no coincide (--no-verify, amend, etc.) lo registra en specs/_bypass.log con hash.
//
// Cada rechazo nombra el comando que lo resuelve. Un mensaje que no nombra salida es un bug.

import { execSync } from "node:child_process";
import { readFileSync, existsSync, readdirSync, appendFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { checkArtifact } from "./read-proof.mjs";

const stage = process.argv[2];
const ROOT = execSync("git rev-parse --show-toplevel", { encoding: "utf8" }).trim();
const CFG_PATH = join(ROOT, ".cursor/sdd.paths.json");
if (!existsSync(CFG_PATH)) {
  // No configurado ≠ fallo: el recibo (check-receipt.mjs) sigue siendo el gate. Se avisa una vez por corrida.
  console.error(`⚠️  SDD gate desactivado: falta ${CFG_PATH}. Sin ruteo por diff hasta que exista.`);
  process.exit(0);
}
const CFG = JSON.parse(readFileSync(CFG_PATH, "utf8"));

const MAX_COMMAND_BUFFER = 16 * 1024 * 1024;
function sh(cmd, input) {
  return lf(execSync(cmd, { cwd: ROOT, encoding: "utf8", input, stdio: ["pipe", "pipe", "ignore"], maxBuffer: MAX_COMMAND_BUFFER })).trim();
}
const lf = (s) => s.replace(/\r\n?/g, "\n"); // Windows/CRLF: los regex con ^ $ y \n asumen LF
const read = (p) => lf(readFileSync(p, "utf8"));
function globToRegex(glob) {
  let re = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === "*") {
      if (glob[i + 1] === "*") {
        i++;
        if (glob[i + 1] === "/") { i++; re += "(?:.*/)?"; } else re += ".*";
      } else re += "[^/]*";
    } else if (c === "?") re += "[^/]";
    else re += c.replace(/[.+^${}()|[\]\\/]/g, "\\$&");
  }
  return new RegExp(`^${re}$`);
}
const matchAny = (file, globs) => globs.some((g) => globToRegex(g).test(file));

// ---------- 1. señales del diff ----------
function changedFiles(range) {
  const out = range ? sh(`git diff --name-only ${range}`) : sh("git diff --cached --name-only --diff-filter=ACMR");
  return out.split("\n").filter(Boolean).filter((f) => !matchAny(f, CFG.ignore));
}
function diffText(range) {
  return range ? sh(`git diff -U0 ${range}`) : sh("git diff --cached -U0 --diff-filter=ACMR");
}
function triggers(range) {
  const files = changedFiles(range);
  const hits = new Map(); // file -> [reasons]
  for (const f of files) {
    for (const g of CFG.specRequired.paths) if (globToRegex(g).test(f)) push(hits, f, `path ${g}`);
  }
  const diff = diffText(range);
  let current = null;
  for (const line of diff.split("\n")) {
    if (line.startsWith("+++ b/")) { current = line.slice(6); continue; }
    if (!current || !line.startsWith("+") || line.startsWith("+++")) continue;
    if (matchAny(current, CFG.ignore)) continue;
    for (const p of CFG.specRequired.diffPatterns) {
      if (new RegExp(p.regex).test(line)) push(hits, current, `patrón: ${p.reason}`);
    }
  }
  return hits;
}
function push(map, k, v) { const a = map.get(k) ?? []; if (!a.includes(v)) a.push(v); map.set(k, a); }


// ---------- aprobación con hash (el checkpoint no es falsificable por regex) ----------
// Línea: "Aprobado por dev: YYYY-MM-DD sha256:xxxxxxxxxxxx" (12 hex).
// El hash se calcula sobre el spec SIN la línea de aprobación (LF-normalizado, trim).
// Cualquier edición posterior del spec invalida el hash → re-aprobar con:
//   node .cursor/scripts/sdd/sdd-gate.mjs approve specs/<feature>
const APPROVAL_RE = /^Aprobado por dev:\s*(\d{4}-\d{2}-\d{2})\s+sha256:([0-9a-f]{12})(?:\s+\(sellado por agente\))?\s*$/m;
function specDigest(specText) {
  const body = lf(specText).split("\n").filter((l) => !/^(Aprobado por dev|Lectura):/.test(l)).join("\n").trim(); // las líneas Lectura: se actualizan sin re-aprobar
  return createHash("sha256").update(body).digest("hex").slice(0, 12);
}
function specApproved(specText) {
  const m = lf(specText).match(APPROVAL_RE);
  return !!m && m[2] === specDigest(specText);
}
function tooBroad(glob) {
  // Un path literal (sin comodines) es preciso aunque viva en la raíz: "next.config.ts"
  // acota a UN archivo, no es ancho. El umbral de 2 segmentos literales aplica solo a
  // globs con comodines, donde 1 segmento no acota nada ("src/**").
  const hasWildcard = /[*?]/.test(glob);
  if (!hasWildcard) return false;
  const literals = glob.split("/").filter((seg) => seg && !/[*?]/.test(seg));
  return literals.length < 2;
}

// ---------- 2. specs aprobadas ----------
function loadSpecs() {
  const dir = join(ROOT, CFG.specsDir);
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && !d.name.startsWith("_"))
    .map((d) => {
      const base = join(dir, d.name);
      const specPath = join(base, "spec.md");
      const explorePath = join(base, "explore.md");
      const spec = existsSync(specPath) ? read(specPath) : null;
      const explore = existsSync(explorePath) ? read(explorePath) : null;
      const approved = spec ? specApproved(spec) : false;
      const byAgent = !!spec && /^Aprobado por dev:.*\(sellado por agente\)\s*$/m.test(lf(spec));
      const verifyPath = join(base, "verify.md");
      const closed = existsSync(verifyPath) && /^Veredicto:\s*listo para archivar\s*$/mi.test(read(verifyPath));
      const REQUIRED = ["## Propiedades del cambio", "## Memoria previa consultada", "## Blast radius (codegraph)"];
      const missing = explore ? REQUIRED.filter((h) => !new RegExp(`^${h.replace(/[()]/g, "\\$&")}`, "m").test(explore)) : REQUIRED;
      const hasProps = missing.length === 0;
      const globs = spec ? parsePaths(spec) : [];
      const broadGlobs = globs.filter(tooBroad);
      const adrRef = spec ? (spec.match(/^ADR:\s*(\S+)/m)?.[1] ?? null) : null;
      let adrProblem = null;
      if (adrRef) {
        const adrPath = join(ROOT, adrRef);
        if (!existsSync(adrPath)) adrProblem = `ADR referenciado no existe: ${adrRef}`;
        else if (!/^status:\s*accepted/m.test(read(adrPath))) adrProblem = `ADR ${adrRef} no está "status: accepted" (el dev lo acepta en el checkpoint de design)`;
      }
      const readProblems = [
        ...(explore ? checkArtifact("explore.md", explore).map((p) => `explore.md: ${p}`) : []),
        ...(spec ? checkArtifact("spec.md", spec).map((p) => `spec.md: ${p}`) : []),
      ];
      return { name: d.name, spec: !!spec, explore: !!explore, approved, byAgent, closed, hasProps, missing, globs, broadGlobs, adrProblem, readProblems };
    });
}
function parsePaths(spec) {
  // Cortar en el próximo H2. NO usar `(?=\s*$)` con /m: en JS `$` matchea fin de CADA
  // línea y el bloque quedaba en 1 sola línea de globs (falso "no cubre" en pre-commit).
  // Si no hay otro H2 (fixtures de test), tomar hasta EOF y filtrar meta-líneas.
  const m = spec.match(/^## Paths en scope[ \t]*\n([\s\S]*?)(?=\n## )/m)
    ?? spec.match(/^## Paths en scope[ \t]*\n([\s\S]+)/m);
  if (!m) return [];
  return m[1]
    .split("\n")
    .map((l) => l.replace(/^[-*]\s*`?|`?\s*$/g, "").trim())
    .filter(Boolean)
    .filter((g) => !/^(Aprobado por|Lectura:|---+$|>)/.test(g));
}

function gate(range) {
  const hits = triggers(range);
  if (hits.size === 0) return ok("sin señales spec-required en el diff");
  if (!existsSync(join(ROOT, ".cursor", "sdd.readproof.json"))) console.error("⚠️  Prueba de lectura DESACTIVADA: falta .cursor/sdd.readproof.json (lo trae sync-kit). Las reglas bajo demanda no se verifican.");
  const specs = loadSpecs();
  const problems = [];
  for (const [file, reasons] of hits) {
    const covering = specs.filter((s) => matchAny(file, s.globs.filter((g) => !tooBroad(g))));
    const why = `${file}  ←  ${reasons.join(", ")}`;
    if (covering.length === 0) {
      problems.push(`${why}\n     ninguna specs/*/spec.md lo lista en "## Paths en scope"`);
      continue;
    }
    // Si hay al menos una spec aprobada que cubre el path, validar SOLO esa(s).
    // Specs WIP/huérfanas que también matchean el glob no deben envenenar el commit.
    const approvedCovering = covering.filter((s) => s.approved);
    const toValidate = approvedCovering.length ? approvedCovering : covering;
    for (const s of toValidate) {
      if (!s.explore) problems.push(`${why}\n     specs/${s.name}/explore.md no existe`);
      else if (!s.hasProps) problems.push(`${why}\n     specs/${s.name}/explore.md sin sección(es): ${s.missing.join(", ")}`);
      if (s.broadGlobs.length) problems.push(`${why}\n     specs/${s.name}/spec.md: glob(s) demasiado anchos en "## Paths en scope": ${s.broadGlobs.join(", ")} (mínimo 2 segmentos literales, ej. src/wallet/**)`);
      if (!s.approved) problems.push(`${why}\n     specs/${s.name}/spec.md sin aprobación válida (falta, PENDIENTE, o el spec cambió después de aprobar)`);
      if (s.adrProblem) problems.push(`${why}\n     ${s.adrProblem}`);
      if (s.closed) problems.push(`${why}\n     specs/${s.name} ya está verificada ("listo para archivar"): corré sdd-archive (→ specs/_done/) y abrí una spec nueva para este cambio`);
      for (const r of s.readProblems) problems.push(`${why}\n     specs/${s.name}/${r}`);
    }
  }
  if (problems.length === 0) {
    return ok(`spec-required cubierto por: ${[...new Set(specs.filter((s) => [...hits.keys()].some((f) => matchAny(f, s.globs))).map((s) => s.name))].join(", ")}`);
  }
  console.error(`\n❌ SDD gate (${stage}) — el diff toca áreas que exigen spec:\n`);
  for (const p of problems) console.error(`  ${p}`);
  console.error(`
  Para resolver:
    1. Corré sdd-explore  → specs/<feature>/explore.md con "## Propiedades del cambio",
                            "## Memoria previa consultada" y "## Blast radius (codegraph)"
    2. Corré sdd-spec     → escribe specs/<feature>/spec.md con "## Paths en scope" (globs
                            concretos, >=2 segmentos literales) y "Aprobado por dev: PENDIENTE"
    2b. Aprobala VOS:      node .cursor/scripts/sdd/sdd-gate.mjs approve specs/<feature>
                            (escribe fecha + sha256 del contenido; editar el spec la invalida)
    2c. Prueba de lectura: el agente lee COMPLETA cada regla que pide el mensaje y copia la
                            línea final "Código de lectura: xxxxxxxx" como "Lectura: .cursor/<regla> xxxxxxxx"
                            (agregar/actualizar esas líneas NO invalida la aprobación)
    3. Volvé a intentar el commit.
  Bypass consciente:  git commit --no-verify  (queda registrado en ${CFG.bypassLog} con hash;
                      poné el motivo en SDD_BYPASS_REASON="...")
`);
  process.exit(1);
}
function ok(msg) { console.log(`✅ SDD gate (${stage}): ${msg}`); }
function today() { return new Date().toISOString().slice(0, 10); }

// ---------- 3. bypass con rastro ----------
// El árbol aprobado es el del recibo (.sdd/receipt.json, escrito por verify-receipt.mjs).
// Si HEAD^{tree} no coincide con receipt.tree, este commit no pasó por el recibo:
// --no-verify, amend, rebase, commit desde otra herramienta. Se registra, no se bloquea.
function approvedTree() {
  const p = join(ROOT, ".sdd", "receipt.json");
  if (!existsSync(p)) return null;
  try { return JSON.parse(read(p)).tree ?? null; } catch { return null; }
}
function postCommit() {
  const head = sh("git rev-parse HEAD");
  const tree = sh("git rev-parse HEAD:"); // tree de HEAD; sin "^" porque cmd.exe (Windows) lo trata como escape
  if (approvedTree() === tree) return;
  let range;
  try { sh(`git rev-parse ${head}~1`); range = `${head}~1..${head}`; } catch { return; } // commit raíz
  const hits = triggers(range);
  if (hits.size === 0) return; // sin señales spec-required → no interesa
  const reason = process.env.SDD_BYPASS_REASON || "sin motivo declarado";
  const author = sh("git log -1 --format=%an");
  const line = `${today()}  ${head.slice(0, 10)}  tree=${tree.slice(0, 10)}  ${author}  señales=[${[...hits.keys()].join(", ")}]  motivo="${reason}"\n`;
  mkdirSync(dirname(join(ROOT, CFG.bypassLog)), { recursive: true });
  appendFileSync(join(ROOT, CFG.bypassLog), line);
  console.error(`\n⚠️  SDD bypass registrado en ${CFG.bypassLog}: ${head.slice(0, 10)} entró sin recibo.\n   Commiteá el log en el próximo commit; pre-push lo va a listar.\n`);
}
function prePush() {
  const stdin = lf(readFileSync(0, "utf8")).trim();
  if (!stdin) return ok("nada que pushear");
  for (const l of stdin.split("\n")) {
    const [, localSha, , remoteSha] = l.split(" ");
    if (/^0+$/.test(localSha)) continue; // delete
    let base = remoteSha;
    if (/^0+$/.test(remoteSha)) {
      try { base = sh(`git merge-base ${localSha} origin/HEAD`); }
      catch { base = sh(`git rev-list --max-parents=0 ${localSha}`).split("\n").pop(); }
    }
    gate(`${base}..${localSha}`);
    const log = join(ROOT, CFG.bypassLog);
    if (existsSync(log)) {
      const shas = sh(`git rev-list ${base}..${localSha}`).split("\n");
      const bypassed = readFileSync(log, "utf8").split("\n").filter((x) => shas.some((s) => x.includes(s.slice(0, 10))));
      if (bypassed.length) {
        console.error(`\n⚠️  Este push incluye ${bypassed.length} commit(s) que entraron con bypass:\n  ${bypassed.join("\n  ")}\n  Se permite el push; quedan visibles para el PR.\n`);
      }
    }
  }
}


// ---------- status: qué ciclos SDD siguen abiertos y qué artefacto les falta ----------
// Solo lectura. Una spec fuera de specs/_done/ sigue aprobando commits que matcheen sus globs.
function status() {
  const ARTS = ["explore.md", "spec.md", "design.md", "tasks.md", "verify.md"];
  const open = loadSpecs();
  if (!open.length) { console.log("✅ sin ciclos SDD abiertos en specs/"); return; }
  console.log(`Ciclos SDD abiertos (${open.length}) — cerrarlos = sdd-archive → specs/_done/\n`);
  for (const s of open) {
    const base = join(ROOT, CFG.specsDir, s.name);
    const has = ARTS.map((a) => (existsSync(join(base, a)) ? "✔" : "·") + a.replace(".md", ""));
    const est = s.closed ? "VERIFICADA → archivar" : s.approved ? (s.byAgent ? "aprobada (por agente)" : "aprobada") : "SIN APROBAR";
    console.log(`  ${s.name.padEnd(28)} ${has.join("  ")}  ${est}`);
  }
}

// ---------- approve: el dev sella el spec (fecha + hash del contenido) ----------
function approve(specDirArg) {
  if (!specDirArg) { console.error("uso: sdd-gate.mjs approve specs/<feature>"); process.exit(2); }
  const specPath = join(ROOT, specDirArg, "spec.md");
  if (!existsSync(specPath)) { console.error(`✖ no existe ${specPath}`); process.exit(2); }
  const raw = readFileSync(specPath, "utf8");
  const kept = raw.split(/\r?\n/).filter((l) => !/^Aprobado por dev:/.test(l));
  while (kept.length && kept[kept.length - 1].trim() === "") kept.pop();
  const body = kept.join("\n");
  // Sin terminal interactiva lo sella un agente (autorización delegada por el dev): queda a la vista.
  const byAgent = !process.stdin.isTTY;
  const line = `Aprobado por dev: ${today()} sha256:${specDigest(body)}${byAgent ? " (sellado por agente)" : ""}`;
  writeFileSync(specPath, body + "\n\n" + line + "\n");
  console.log(`✅ ${specDirArg}/spec.md aprobado: ${line}`);
}

switch (stage) {
  case "pre-commit": gate(); break;
  case "pre-push": prePush(); break;
  case "post-commit": postCommit(); break;
  case "approve": approve(process.argv[3]); break;
  case "status": status(); break;
  default:
    console.error("uso: sdd-gate.mjs <pre-commit|pre-push|post-commit|status|approve specs/<feature>>");
    process.exit(2);
}
