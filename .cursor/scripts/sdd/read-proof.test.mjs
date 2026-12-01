// Prueba de lectura: el gate rechaza artefactos que no citan (o citan viejo) el código de las reglas bajo demanda.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, mkdirSync, rmSync, readFileSync, cpSync, appendFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { contentCode, stampedCode, loadConfig, ruleFiles, KIT } from "./read-proof.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const EXPLORE = "# e\n## Memoria previa consultada\n- x\n## Blast radius (codegraph)\n- x\n## Propiedades del cambio\n- x\n";
const RULES = ruleFiles(loadConfig());

function mkRepo() {
  const dir = mkdtempSync(join(tmpdir(), "sdd-read-"));
  const g = (...a) => execFileSync("git", a, { cwd: dir, encoding: "utf8" }).trim();
  g("init", "-q"); g("config", "user.email", "t@t"); g("config", "user.name", "t");
  cpSync(here, join(dir, ".cursor", "scripts", "sdd"), { recursive: true });
  cpSync(join(KIT, "sdd.readproof.json"), join(dir, ".cursor", "sdd.readproof.json"));
  for (const r of RULES) { mkdirSync(dirname(join(dir, ".cursor", r)), { recursive: true }); cpSync(join(KIT, r), join(dir, ".cursor", r)); }
  writeFileSync(join(dir, ".cursor", "sdd.paths.json"), JSON.stringify({ specRequired: { paths: ["src/**/wallet/**"], diffPatterns: [] }, specsDir: "specs", bypassLog: "specs/_bypass.log", ignore: ["specs/**"] }));
  writeFileSync(join(dir, "README.md"), "x\n"); g("add", "-A"); g("commit", "-q", "-m", "init");
  const gate = (...args) => spawnSync("node", [join(dir, ".cursor/scripts/sdd/sdd-gate.mjs"), ...args], { cwd: dir, encoding: "utf8" });
  const write = (rel, c) => { mkdirSync(dirname(join(dir, rel)), { recursive: true }); writeFileSync(join(dir, rel), c); };
  const lines = (artifact) => loadConfig().required[artifact].map((r) => `Lectura: .cursor/${r} ${contentCode(readFileSync(join(dir, ".cursor", r), "utf8"))}`).join("\n");
  return { dir, g, gate, write, lines, done: () => rmSync(dir, { recursive: true, force: true }) };
}

test("las reglas del kit tienen el código de lectura al día (si falla: read-proof.mjs stamp)", () => {
  for (const r of RULES) { const t = readFileSync(join(KIT, r), "utf8"); assert.equal(stampedCode(t), contentCode(t), r); }
});

test("spec aprobada pero sin líneas Lectura → rechaza y dice que no leyó", () => {
  const r = mkRepo();
  r.write("src/wallet/a.ts", "x\n"); r.write("specs/f/explore.md", EXPLORE);
  r.write("specs/f/spec.md", "# s\n## Paths en scope\n- src/**/wallet/**\n\nAprobado por dev: PENDIENTE\n");
  r.gate("approve", "specs/f"); r.g("add", "-A");
  const p = r.gate("pre-commit");
  assert.equal(p.status, 1);
  assert.match(p.stderr, /no leyó esa regla/);
  r.done();
});

test("con las líneas Lectura correctas → pasa, y agregarlas NO invalida la aprobación", () => {
  const r = mkRepo();
  r.write("src/wallet/a.ts", "x\n"); r.write("specs/f/explore.md", EXPLORE + r.lines("explore.md") + "\n");
  r.write("specs/f/spec.md", "# s\n## Paths en scope\n- src/**/wallet/**\n\nAprobado por dev: PENDIENTE\n");
  r.gate("approve", "specs/f");
  appendFileSync(join(r.dir, "specs/f/spec.md"), r.lines("spec.md") + "\n"); // agregadas DESPUÉS de aprobar
  r.g("add", "-A");
  const p = r.gate("pre-commit");
  assert.equal(p.status, 0, p.stderr);
  r.done();
});

test("la regla cambió después de leerla → rechaza por código viejo", () => {
  const r = mkRepo();
  r.write("src/wallet/a.ts", "x\n"); r.write("specs/f/explore.md", EXPLORE + r.lines("explore.md") + "\n");
  r.write("specs/f/spec.md", "# s\n## Paths en scope\n- src/**/wallet/**\n\n" + r.lines("spec.md") + "\n\nAprobado por dev: PENDIENTE\n");
  r.gate("approve", "specs/f");
  appendFileSync(join(r.dir, ".cursor", RULES[0]), "\n- regla nueva\n");
  r.g("add", "-A");
  const p = r.gate("pre-commit");
  assert.equal(p.status, 1);
  assert.match(p.stderr, /código viejo/);
  r.done();
});
