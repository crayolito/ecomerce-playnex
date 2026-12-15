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
const RULES = ruleFiles(loadConfig());

function mkRepo() {
  const dir = mkdtempSync(join(tmpdir(), "sdd-read-"));
  const g = (...a) => execFileSync("git", a, { cwd: dir, encoding: "utf8" }).trim();
  g("init", "-q"); g("config", "user.email", "t@t"); g("config", "user.name", "t");
  cpSync(here, join(dir, ".cursor", "scripts", "sdd"), { recursive: true });
  cpSync(join(KIT, "sdd.readproof.json"), join(dir, ".cursor", "sdd.readproof.json"));
  for (const r of RULES) { mkdirSync(dirname(join(dir, ".cursor", r)), { recursive: true }); cpSync(join(KIT, r), join(dir, ".cursor", r)); }
  writeFileSync(join(dir, ".cursor", "sdd.paths.json"), JSON.stringify({ specRequired: { paths: ["src/**/wallet/**"], diffPatterns: [] }, featuresDir: "odd/tasks", bypassLog: "odd/tasks/_bypass.log", ignore: ["odd/**"] }));
  writeFileSync(join(dir, "README.md"), "x\n"); g("add", "-A"); g("commit", "-q", "-m", "init");
  const gate = (...args) => spawnSync("node", [join(dir, ".cursor/scripts/sdd/sdd-gate.mjs"), ...args], { cwd: dir, encoding: "utf8" });
  const doc = (head) => `# f\nPaths: src/**/wallet/**\nEstado: abierta\n${head}Aprobado por dev: PENDIENTE\n\n## Specs\n- S1: x\n\n## Tasks\n- T1\n\n## Log\n- L1\n`;
  const approve = () => gate("approve", "odd/tasks/f.md", "--dev-dijo", "ok");
  const write = (rel, c) => { mkdirSync(dirname(join(dir, rel)), { recursive: true }); writeFileSync(join(dir, rel), c); };
  const lines = (artifact) => loadConfig().required[artifact].map((r) => `Lectura: .cursor/${r} ${contentCode(readFileSync(join(dir, ".cursor", r), "utf8"))}`).join("\n");
  return { dir, g, gate, write, lines, doc, approve, done: () => rmSync(dir, { recursive: true, force: true }) };
}

test("las reglas del kit tienen el código de lectura al día (si falla: read-proof.mjs stamp)", () => {
  for (const r of RULES) { const t = readFileSync(join(KIT, r), "utf8"); assert.equal(stampedCode(t), contentCode(t), r); }
});

test("documento aprobado pero sin línea Lectura → rechaza y dice que no leyó", () => {
  const r = mkRepo();
  r.write("src/wallet/a.ts", "x\n"); r.write("odd/tasks/f.md", r.doc("")); r.approve(); r.g("add", "-A");
  const p = r.gate("pre-commit");
  assert.equal(p.status, 1);
  assert.match(p.stderr, /no leyó esa regla/);
  r.done();
});

test("con la línea Lectura correcta → pasa, y agregarla después NO invalida la aprobación", () => {
  const r = mkRepo();
  r.write("src/wallet/a.ts", "x\n"); r.write("odd/tasks/f.md", r.doc("")); r.approve();
  const t = readFileSync(join(r.dir, "odd/tasks/f.md"), "utf8").replace("Estado: abierta\n", "Estado: abierta\n" + r.lines("feature") + "\n");
  writeFileSync(join(r.dir, "odd/tasks/f.md"), t); r.g("add", "-A");
  const p = r.gate("pre-commit");
  assert.equal(p.status, 0, p.stderr);
  r.done();
});

test("la regla cambió después de leerla → rechaza por código viejo", () => {
  const r = mkRepo();
  r.write("src/wallet/a.ts", "x\n"); r.write("odd/tasks/f.md", r.doc(r.lines("feature") + "\n")); r.approve();
  appendFileSync(join(r.dir, ".cursor", RULES[0]), "\n- regla nueva\n");
  r.g("add", "-A");
  const p = r.gate("pre-commit");
  assert.equal(p.status, 1);
  assert.match(p.stderr, /código viejo/);
  r.done();
});
