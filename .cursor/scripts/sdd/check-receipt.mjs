#!/usr/bin/env node
// SDD — gate de pre-commit.
// Bloquea el commit si no hay recibo, si el árbol a commitear no es el verificado,
// o si el diff stageado supera el presupuesto de revisión (400 líneas por defecto).
// Falla cerrado: cualquier duda = no commit.

import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const fail = (msg) => { console.error(`\n✖ commit bloqueado — ${msg}\n`); process.exit(1); };

const root = git('rev-parse', '--show-toplevel');
const cfgPath = join(root, '.cursor', 'sdd.receipt.json');
const cfg = existsSync(cfgPath) ? JSON.parse(readFileSync(cfgPath, 'utf8')) : {};
const receiptPath = join(root, '.sdd', 'receipt.json');

// --- 1. Recibo presente y bien formado
if (!existsSync(receiptPath)) fail('no hay recibo. Corré `npm run sdd:verify` sobre lo stageado.');
let receipt;
try { receipt = JSON.parse(readFileSync(receiptPath, 'utf8')); } catch { fail('recibo ilegible. Volvé a correr `npm run sdd:verify`.'); }
if (receipt.version !== 1 || typeof receipt.tree !== 'string') fail('recibo con formato desconocido.');
// El recibo debe cubrir EXACTAMENTE los gates configurados: un recibo escrito a mano
// con "gates": {} (o con menos gates que la config) no vale nada.
const gatePath = join(root, '.cursor', 'scripts', 'sdd', 'sdd-gate.mjs');
const sensible = existsSync(gatePath) && spawnSync('node', [gatePath, 'sensible'], { cwd: root }).status === 10;
const configured = { ...(cfg.gates ?? {}), ...(sensible ? cfg.gatesSensibles ?? {} : {}) };
if (!Object.keys(configured).length) fail(`\`${cfgPath}\` sin "gates". Sin gates configurados no hay recibo válido.`);
for (const [name, cmd] of Object.entries(configured)) {
  const g = (receipt.gates ?? {})[name];
  if (!g) fail(`el recibo no incluye el gate configurado "${name}". Volvé a correr \`npm run sdd:verify\`.`);
  if (g.cmd !== cmd) fail(`el gate "${name}" del recibo corrió otro comando que el configurado (la config cambió). Volvé a correr \`npm run sdd:verify\`.`);
  if (g.exit !== 0) fail(`el recibo registra el gate "${name}" en rojo (exit ${g.exit}).`);
}

// --- 2. El árbol que se commitea es EXACTAMENTE el verificado
const tree = git('write-tree');
if (tree !== receipt.tree) {
  fail(`el candidato cambió después de verificar.\n   verificado ${receipt.tree}\n   a commitear ${tree}\n   Volvé a correr \`npm run sdd:verify\`.`);
}
let head = null;
try { head = git('rev-parse', 'HEAD'); } catch { /* sin commits */ }
if ((receipt.head ?? null) !== head) {
  fail('el recibo fue emitido sobre otro HEAD (hubo commit/rebase en el medio). Volvé a verificar.');
}

// --- 3. Presupuesto de revisión (punto 2 del plan: PRs de ≤400 líneas)
const budget = cfg.budget ?? {};
const maxLines = Number.isInteger(budget.maxLines) ? budget.maxLines : 400;
const exclude = (budget.exclude ?? ['package-lock.json', 'pnpm-lock.yaml', 'yarn.lock', 'odd/tasks/', 'specs/', '.snap'])
  .map((p) => p.toLowerCase());
const numstat = git('diff', '--cached', '--numstat');
let lines = 0;
for (const row of numstat.split('\n').filter(Boolean)) {
  const [add, del, file] = row.split('\t');
  if (add === '-' || del === '-') continue; // binario
  const f = file.toLowerCase();
  if (exclude.some((p) => f.includes(p))) continue;
  lines += Number(add) + Number(del);
}
// ODD: ~400 líneas es una guía, no un tope. Por defecto avisa; "budget.mode": "block" lo vuelve tope.
// Un merge trae la feature entera (ya revisada por unidad): el presupuesto no aplica; el recibo sí.
const merging = process.env.SDD_MERGE === '1';
if (lines > maxLines && !process.env.SDD_SIZE_EXCEPTION && !merging) {
  const msg = `${lines} líneas stageadas > guía de ${maxLines}. Si la solución correcta es más grande, explicá por qué en el Log del documento ODD; no partas artificialmente.`;
  if (budget.mode === 'block') fail(`${msg}\n   Excepción aceptada por el dev: SDD_SIZE_EXCEPTION=1 git commit ...`);
  console.warn(`⚠️  ${msg}`);
}

console.log(`✔ recibo válido (tree ${tree.slice(0, 12)}, ${lines} líneas)`);
