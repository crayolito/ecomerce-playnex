#!/usr/bin/env node
// sdd-gate.mjs — control determinista para trabajo ODD. Cero dependencias.
//
// Uso:
//   node .cursor/scripts/sdd/sdd-gate.mjs pre-commit | pre-push | post-commit   (hooks)
//   node .cursor/scripts/sdd/sdd-gate.mjs status                                (features abiertas)
//   node .cursor/scripts/sdd/sdd-gate.mjs approve odd/tasks/<f>.md [--dev-dijo "..."]
//
// 1. Si el diff toca una zona sensible (.cursor/sdd.paths.json), exige un odd/tasks/<feature>.md
//    ABIERTO cuyo "Paths:" lo cubra, con "## Specs" aprobado (hash) y prueba de lectura.
// 2. Feature cerrada (Estado: cerrada) ya no cubre cambios nuevos.
// 3. Bypass con rastro: commit sin recibo (--no-verify, amend) queda en el log con hash.
// Cada rechazo nombra el comando que lo resuelve.

import { execFileSync, execSync } from "node:child_process";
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


// ---------- documento ODD de la feature: odd/tasks/<feature>.md ----------
// Cabecera (antes de "## Specs"), líneas que el gate lee:
//   Paths: src/wallet/**, db/migrations/**        ← globs concretos que la feature toca
//   Estado: abierta | cerrada                     ← cerrada = ya no cubre cambios nuevos
//   Aprobado por dev: YYYY-MM-DD sha256:xxxxxxxxxxxx [(sellado por agente; dev dijo: "...")]
//   Lectura: .cursor/rules/<regla> <código>       ← reglas de sdd.readproof.json → "feature"
//   ADR: decisions/<archivo>.md                    ← opcional; debe estar "status: accepted"
// La aprobación sella SOLO "## Specs" (el QUÉ): Tasks y Log crecen sin re-aprobar.
const FEATURES_DIR = CFG.featuresDir ?? "odd/tasks";
const APPROVAL_RE = /^Aprobado por dev:\s*(\d{4}-\d{2}-\d{2})\s+sha256:([0-9a-f]{12})(?:\s+\(sellado por agente; dev dijo: ".+"\))?\s*$/m;
function specsSection(doc) {
  const lines = lf(doc).split("\n");
  const i = lines.findIndex((l) => /^## Specs\s*$/.test(l));
  if (i < 0) return "";
  let j = i + 1;
  while (j < lines.length && !/^## /.test(lines[j])) j++;
  return lines.slice(i + 1, j).join("\n").trim();
}
function specDigest(doc) {
  return createHash("sha256").update(specsSection(doc)).digest("hex").slice(0, 12);
}
function specApproved(doc) {
  const m = lf(doc).match(APPROVAL_RE);
  return !!m && m[2] === specDigest(doc);
}
function header(doc) { const t = lf(doc); const i = t.search(/^## /m); return i < 0 ? t : t.slice(0, i); }
function headerValue(doc, key) { return header(doc).match(new RegExp(`^${key}:\\s*(.+)$`, "m"))?.[1].trim() ?? null; }
function tooBroad(glob) {
  // Un path literal (sin comodines) es preciso aunque viva en la raíz. Con comodines,
  // menos de 2 segmentos literales no acota nada ("src/**").
  if (!/[*?]/.test(glob)) return false;
  return glob.split("/").filter((seg) => seg && !/[*?]/.test(seg)).length < 2;
}

function loadSpecs() {
  const dir = join(ROOT, FEATURES_DIR);
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isFile() && d.name.endsWith(".md") && !d.name.startsWith("_") && !/^readme\.md$/i.test(d.name))
    .map((d) => {
      const rel = `${FEATURES_DIR}/${d.name}`;
      const doc = read(join(dir, d.name));
      const globs = (headerValue(doc, "Paths") ?? "").split(",").map((g) => g.trim().replace(/^`|`$/g, "")).filter(Boolean);
      const hasSpecs = specsSection(doc) !== "";
      const approved = hasSpecs && specApproved(doc);
      const byAgent = /^Aprobado por dev:.*\(sellado por agente;/m.test(header(doc));
      const closed = /^cerrada$/i.test(headerValue(doc, "Estado") ?? "");
      const adrRef = headerValue(doc, "ADR");
      let adrProblem = null;
      if (adrRef) {
        const adrPath = join(ROOT, adrRef);
        if (!existsSync(adrPath)) adrProblem = `ADR referenciado no existe: ${adrRef}`;
        else if (!/^status:\s*accepted/m.test(read(adrPath))) adrProblem = `ADR ${adrRef} no está "status: accepted"`;
      }
      const readProblems = checkArtifact("feature", header(doc));
      return { name: d.name.replace(/\.md$/, ""), rel, hasSpecs, approved, byAgent, closed, globs, broadGlobs: globs.filter(tooBroad), adrProblem, readProblems };
    });
}

// ---------- pre-push: cobertura por documentos ya cerrados ----------
// Cada commit pasó el gate de pre-commit con su documento ABIERTO. Al pushear, el documento ya puede
// estar cerrado: no por eso el commit deja de estar cubierto. Un archivo del rango queda cubierto si CADA
// commit que lo toca cae dentro de la vida de algún documento cerrado y aprobado (Specs sin cambios) que
// lo lista: después de que el documento existió y antes (o en) el commit que lo cerró.
// Un commit posterior al cierre que toca lo mismo sigue bloqueado: necesita un documento nuevo.
function git(args) {
  return lf(execFileSync("git", args, { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: MAX_COMMAND_BUFFER })).trim();
}
function isAncestor(a, b) {
  try { execFileSync("git", ["merge-base", "--is-ancestor", a, b], { cwd: ROOT, stdio: "ignore" }); return true; }
  catch { return false; }
}
// Primer commit del documento y el commit que lo dejó cerrado (el último paso de abierta → cerrada).
function docLifecycle(rel) {
  let shas = [];
  try { shas = git(["log", "--reverse", "--format=%H", "--", rel]).split("\n").filter(Boolean); } catch { return null; }
  if (!shas.length) return null;
  let closure = null;
  let prevClosed = false;
  for (const sha of shas) {
    let content = null;
    try { content = git(["show", `${sha}:${rel}`]); } catch { content = null; }
    const closed = content !== null && /^cerrada$/i.test(headerValue(content, "Estado") ?? "");
    if (closed && !prevClosed) closure = sha;
    if (!closed) closure = null;
    prevClosed = closed;
  }
  return closure ? { first: shas[0], closure } : null;
}
function coveredBeforeClosure(file, range, closedDocs) {
  let commits = [];
  try { commits = git(["rev-list", range, "--", file]).split("\n").filter(Boolean); } catch { return null; }
  if (!commits.length) return null;
  // Cada commit tiene que caer dentro de la vida de ALGÚN documento cerrado y aprobado (dos features
  // distintas pueden haber tocado el mismo archivo en momentos distintos).
  const vidas = closedDocs.filter((s) => s.approved).map((s) => ({ name: s.name, life: docLifecycle(s.rel) })).filter((v) => v.life);
  const usados = new Set();
  for (const c of commits) {
    const v = vidas.find(({ life }) => isAncestor(life.first, c) && isAncestor(c, life.closure));
    if (!v) return null;
    usados.add(v.name);
  }
  return [...usados].join(", ");
}

function gate(range) {
  const hits = triggers(range);
  if (hits.size === 0) return ok("sin señales de zona sensible en el diff");
  if (!existsSync(join(ROOT, ".cursor", "sdd.readproof.json"))) console.error("⚠️  Prueba de lectura DESACTIVADA: falta .cursor/sdd.readproof.json.");
  const specs = loadSpecs();
  const problems = [];
  const cubiertosCerrados = new Set();
  for (const [file, reasons] of hits) {
    const why = `${file}  ←  ${reasons.join(", ")}`;
    const covering = specs.filter((s) => matchAny(file, s.globs.filter((g) => !tooBroad(g))));
    const open = covering.filter((s) => !s.closed);
    if (covering.length && !open.length) {
      if (stage === "pre-push" && range) {
        const por = coveredBeforeClosure(file, range, covering);
        if (por) { for (const n of por.split(", ")) cubiertosCerrados.add(n); continue; }
      }
      const extra = stage === "pre-push" ? " (hay commits de este rango que tocan este archivo fuera de la vida del documento: antes de crearlo o después de cerrarlo)" : "";
      problems.push(`${why}\n     ${covering.map((s) => s.rel).join(", ")} está cerrada${extra}: abrí un documento ODD nuevo para este cambio`);
      continue;
    }
    if (!open.length) { problems.push(`${why}\n     ningún ${FEATURES_DIR}/*.md abierto lo lista en "Paths:"`); continue; }
    const approvedCovering = open.filter((s) => s.approved);
    for (const s of approvedCovering.length ? approvedCovering : open) {
      if (!s.hasSpecs) problems.push(`${why}\n     ${s.rel} sin sección "## Specs"`);
      if (s.broadGlobs.length) problems.push(`${why}\n     ${s.rel}: glob(s) demasiado anchos en "Paths:": ${s.broadGlobs.join(", ")} (mínimo 2 segmentos literales, ej. src/wallet/**)`);
      if (!s.approved) problems.push(`${why}\n     ${s.rel} sin aprobación válida (falta, o "## Specs" cambió después de aprobar)`);
      if (s.adrProblem) problems.push(`${why}\n     ${s.adrProblem}`);
      for (const r of s.readProblems) problems.push(`${why}\n     ${s.rel}: ${r}`);
    }
  }
  if (problems.length === 0) {
    const abiertas = [...new Set(specs.filter((s) => !s.closed && [...hits.keys()].some((f) => matchAny(f, s.globs))).map((s) => s.name))];
    const partes = [];
    if (abiertas.length) partes.push(abiertas.join(", "));
    if (cubiertosCerrados.size) partes.push(`cerradas, commiteadas mientras estaban abiertas: ${[...cubiertosCerrados].join(", ")}`);
    return ok(`zona sensible cubierta por: ${partes.join(" · ")}`);
  }
  console.error(`\n❌ Gate (${stage}) — el diff toca zonas sensibles y necesita un documento ODD aprobado:\n`);
  for (const p of problems) console.error(`  ${p}`);
  console.error(`
  Para resolver:
    1. ${FEATURES_DIR}/<feature>.md con cabecera "Paths: <globs concretos>" y "## Specs" (formato ODD).
    2. Leé .cursor/rules/constitution-fases.mdc y copiá su "Código de lectura" como
       "Lectura: .cursor/rules/constitution-fases.mdc <código>" en la cabecera.
    3. Aprobación:  node .cursor/scripts/sdd/sdd-gate.mjs approve ${FEATURES_DIR}/<feature>.md
       (desde un agente: --dev-dijo "<las palabras exactas del dev que aprueban>")
    4. Volvé a intentar el commit.
  Bypass consciente:  git commit --no-verify  (queda en ${CFG.bypassLog}; motivo en SDD_BYPASS_REASON="...")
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


// ---------- status: documentos ODD abiertos (solo lectura) ----------
function status() {
  const all = loadSpecs();
  const open = all.filter((s) => !s.closed);
  if (!open.length) { console.log(`✅ sin features abiertas en ${FEATURES_DIR}/ (${all.length} cerradas)`); return; }
  console.log(`Features abiertas (${open.length}; ${all.length - open.length} cerradas) — se cierran con "Estado: cerrada"\n`);
  for (const s of open) {
    const est = s.approved ? (s.byAgent ? "aprobada (sellada por agente)" : "aprobada") : "SIN APROBAR";
    console.log(`  ${s.name.padEnd(30)} ${est}  paths: ${s.globs.join(", ") || "(ninguno)"}`);
  }
}

// ---------- sensible: ¿lo stageado toca zona sensible? (lo usa verify-receipt) ----------
function sensible() { process.exit(triggers().size ? 10 : 0); }

// ---------- approve: sella "## Specs" (fecha + hash) ----------
function approve(relArg) {
  if (!relArg) { console.error(`uso: sdd-gate.mjs approve ${FEATURES_DIR}/<feature>.md [--dev-dijo "..."]`); process.exit(2); }
  const path = join(ROOT, relArg);
  if (!existsSync(path)) { console.error(`✖ no existe ${path}`); process.exit(2); }
  const i = process.argv.indexOf("--dev-dijo");
  const quote = i > 0 ? (process.argv[i + 1] ?? "").trim() : "";
  if (!process.stdin.isTTY && !quote) {
    console.error('✖ Sin terminal interactiva (lo corre un agente). Sellar exige las palabras del dev que aprueban:\n   sdd-gate.mjs approve <doc> --dev-dijo "<cita textual del dev>"');
    process.exit(2);
  }
  const raw = read(path);
  if (!specsSection(raw)) { console.error(`✖ ${relArg} no tiene "## Specs": no hay nada que aprobar`); process.exit(2); }
  const lines = raw.split("\n").filter((l) => !/^Aprobado por dev:/.test(l));
  const specsAt = lines.findIndex((l) => /^## Specs/.test(l));
  const line = `Aprobado por dev: ${today()} sha256:${specDigest(raw)}${quote ? ` (sellado por agente; dev dijo: "${quote.replace(/"/g, "'")}")` : ""}`;
  let at = specsAt;
  while (at > 0 && lines[at - 1].trim() === "") at--;
  lines.splice(at, 0, line);
  writeFileSync(path, lines.join("\n"));
  console.log(`✅ ${relArg} aprobado: ${line}`);
}

switch (stage) {
  case "pre-commit": gate(); break;
  case "pre-push": prePush(); break;
  case "post-commit": postCommit(); break;
  case "approve": approve(process.argv[3]); break;
  case "status": status(); break;
  case "sensible": sensible(); break;
  default:
    console.error("uso: sdd-gate.mjs <pre-commit|pre-push|post-commit|status|sensible|approve odd/tasks/<feature>.md>");
    process.exit(2);
}
