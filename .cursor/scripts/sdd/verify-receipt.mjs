#!/usr/bin/env node
// SDD — recibo determinista.
// Corre los gates configurados en sdd.receipt.json contra el estado EXACTO del index
// y emite .sdd/receipt.json atado al hash del árbol (git write-tree).
// El agente NO escribe este archivo: lo escribe este proceso, o no existe.

import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();

const root = git('rev-parse', '--show-toplevel');
const cfgPath = join(root, '.cursor', 'sdd.receipt.json');
if (!existsSync(cfgPath)) {
  console.error(`✖ Falta ${cfgPath}. Copiá el ejemplo y poné tus comandos reales.`);
  process.exit(2);
}
const cfg = JSON.parse(readFileSync(cfgPath, 'utf8'));
const receiptDir = join(root, '.sdd');
const receiptPath = join(receiptDir, 'receipt.json');

// 1) Worktree == index. Si hay cambios sin stagear o archivos sin trackear,
//    los tests no reflejan lo que se va a commitear → no hay recibo.
// OJO: sin trim — el primer carácter de cada línea puede ser un espacio significativo.
const porcelain = execFileSync('git', ['status', '--porcelain', '--untracked-files=all'], { encoding: 'utf8' });
const dirty = porcelain
  .split('\n')
  .filter(Boolean)
  .filter((l) => l.startsWith('??') || l[1] !== ' ');
if (dirty.length) {
  console.error('✖ Worktree ≠ index. Stageá todo lo que forma parte de la unidad (git add) o descartalo:');
  for (const l of dirty) console.error('   ' + l);
  process.exit(2);
}

// 2) Gates. Cada uno es un proceso real; el exit code lo captura Node, no el agente.
const gates = cfg.gates ?? {};
if (!Object.keys(gates).length) {
  console.error('✖ sdd.receipt.json sin "gates". Sin gates no hay recibo.');
  process.exit(2);
}
rmSync(receiptPath, { force: true }); // un recibo viejo nunca sobrevive a un verify nuevo

const results = {};
let failed = false;
for (const [name, cmd] of Object.entries(gates)) {
  const t0 = Date.now();
  process.stdout.write(`\n▶ gate ${name}: ${cmd}\n`);
  const r = spawnSync(cmd, { cwd: root, shell: true, encoding: 'utf8', env: process.env });
  const out = (r.stdout ?? '') + (r.stderr ?? '');
  const tail = out.split('\n').filter(Boolean).slice(-15).join('\n');
  results[name] = { cmd, exit: r.status ?? -1, ms: Date.now() - t0, tail };
  console.log(tail);
  console.log(`${r.status === 0 ? '✅' : '❌'} ${name} exit=${r.status} (${results[name].ms} ms)`);
  if (r.status !== 0) failed = true;
}
if (failed) {
  console.error('\n✖ Gate rojo. No se emite recibo.');
  process.exit(1);
}

// 3) Identidad del candidato. Hash del árbol del index: lo calcula git.
const tree = git('write-tree');
let head = null;
try { head = git('rev-parse', 'HEAD'); } catch { /* repo sin commits */ }

const receipt = {
  version: 1,
  tree,
  head,
  createdAt: new Date().toISOString(),
  gates: Object.fromEntries(Object.entries(results).map(([k, v]) => [k, { cmd: v.cmd, exit: v.exit, ms: v.ms }])),
};
mkdirSync(receiptDir, { recursive: true });
writeFileSync(receiptPath, JSON.stringify(receipt, null, 2) + '\n');

// 4) Bloque de evidencia para pegar en el checklist de sdd-verify.
console.log('\n=== RECIBO SDD ===');
console.log(`tree ${tree}`);
console.log(`head ${head ?? '(sin HEAD)'}`);
for (const [k, v] of Object.entries(results)) console.log(`${k}: exit ${v.exit} · ${v.cmd}`);
console.log(`escrito ${receiptPath}`);
console.log('==================');
