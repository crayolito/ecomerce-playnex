#!/usr/bin/env node
// SDD — recibo determinista.
// Corre los gates configurados en sdd.receipt.json contra el estado EXACTO del index
// y emite .sdd/receipt.json atado al hash del árbol (git write-tree).
// El agente NO escribe este archivo: lo escribe este proceso, o no existe.

import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { entryForPath, loadRegistry } from './wt-lib.mjs';

export const SCHEMA_GUARD_FILES = [
  '.cursor/skills/database/schema/schema.sql',
  'db/schema.sql',
];

const sha256 = (file) => {
  if (!existsSync(file)) return null;
  return createHash('sha256').update(readFileSync(file)).digest('hex');
};

const snapshotSchemaFiles = (repoRoot) =>
  Object.fromEntries(
    SCHEMA_GUARD_FILES.map((rel) => {
      const digest = sha256(join(repoRoot, rel));
      return [rel, { exists: digest !== null, sha256: digest }];
    }),
  );

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();

const root = git('rev-parse', '--show-toplevel');
// 0) Un checkout por feature. Un worktree enlazado SOLO vale si lo abrió el kit
//    (wt.mjs new, con la cita del dev, o wt.mjs setup desde la UI de Cursor): así tiene slot
//    (puerto + BD propios), cuenta para el tope y tiene cierre (wt done). Uno creado a mano
//    o por iniciativa del agente se rechaza, como en la Ronda 6.
//    Escape del dev, sin slot: SDD_ALLOW_WORKTREE='dev dijo: "<cita>"'.
const abs = (p) => resolve(root, p);
const gitDir = abs(git('rev-parse', '--git-dir'));
const commonDir = abs(git('rev-parse', '--git-common-dir'));
const allow = (process.env.SDD_ALLOW_WORKTREE ?? '').trim();
let slot = null;
if (gitDir !== commonDir) {
  try { slot = entryForPath(loadRegistry(commonDir), root); } catch (e) { console.error('⚠️  ' + e.message); }
  if (slot) {
    // Los gates corren con el puerto y la BD del slot, no con los del repo principal.
    Object.assign(process.env, slot.env ?? {});
    console.log(`▶ worktree del kit: "${slot.feature}" slot ${slot.slot} (puerto ${slot.port ?? '-'}${slot.db ? `, BD ${slot.db}` : ''})`);
  } else if (!/^dev dijo:\s*\S.{3,}/i.test(allow)) {
    console.error('✖ Estás en un worktree enlazado que el kit no abrió (' + root + ').');
    console.error('  Sin slot no tiene puerto ni BD propios, no cuenta para el tope y nadie lo limpia.');
    console.error('  Volvé al repo principal, o que el dev lo abra con: node .cursor/scripts/sdd/wt.mjs new <feature> --paths "..." --dev-dijo "<sus palabras>"');
    console.error('  (si lo creó Cursor: entrá y corré node .cursor/scripts/sdd/wt.mjs setup)');
    process.exit(2);
  } else {
    // Rastro en el repo principal: queda visible y se commitea con el log de bypass.
    try {
      const cfgPaths = JSON.parse(readFileSync(join(commonDir, '..', '.cursor', 'sdd.paths.json'), 'utf8'));
      const log = join(commonDir, '..', cfgPaths.bypassLog ?? 'odd/tasks/_bypass.log');
      mkdirSync(dirname(log), { recursive: true });
      appendFileSync(log, `${new Date().toISOString()} worktree=${root} ${allow.replace(/\n/g, ' ')}\n`);
    } catch { /* sin config: el aviso queda en la salida */ }
    console.warn('⚠️  worktree autorizado (' + allow + ') — registrado en el log de bypass');
  }
}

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
//    "gates" corren siempre; "gatesSensibles" (los lentos: BD real, build) solo si lo stageado
//    toca una zona sensible de sdd.paths.json. Así una unidad común no paga 15 minutos.
const gatePath = join(root, '.cursor', 'scripts', 'sdd', 'sdd-gate.mjs');
const sensible = existsSync(gatePath) && spawnSync('node', [gatePath, 'sensible'], { cwd: root }).status === 10;
const gates = { ...(cfg.gates ?? {}), ...(sensible ? cfg.gatesSensibles ?? {} : {}) };
if (slot && sensible && slot.db && !slot.dbReady) {
  console.error(`✖ La unidad toca zona sensible y la BD del slot ${slot.slot} (${slot.db}) no está lista.`);
  console.error('  Los gatesSensibles pegarían contra la BD de otro checkout. Arreglá el slot: node .cursor/scripts/sdd/wt.mjs setup');
  process.exit(2);
}
console.log(sensible ? '▶ toca zona sensible: corren gates + gatesSensibles' : '▶ no toca zona sensible: corren solo gates');
if (!Object.keys(gates).length) {
  console.error('✖ sdd.receipt.json sin "gates". Sin gates no hay recibo.');
  process.exit(2);
}
rmSync(receiptPath, { force: true }); // un recibo viejo nunca sobrevive a un verify nuevo

const schemaBefore = snapshotSchemaFiles(root);

const results = {};
let failed = false;
// Salida de cada gate: verde = UNA línea (el exit code y el bloque del recibo son la evidencia).
// Rojo = la salida COMPLETA queda en .sdd/logs/<gate>.log y en pantalla van las últimas RED_LINES
// líneas + la ruta, así no se pierde el nombre del test ni el archivo. SDD_VERBOSE=1 = todo en pantalla.
const RED_LINES = Number(process.env.SDD_RED_LINES) || 80;
const logsDir = join(root, '.sdd', 'logs');
rmSync(logsDir, { recursive: true, force: true });
for (const [name, cmd] of Object.entries(gates)) {
  const t0 = Date.now();
  // La salida va directo a un archivo (escritura sincrónica): por un pipe de Node, un comando que
  // imprime mucho y corta con process.exit() puede perder el final, justo donde está la falla.
  // Además stdout y stderr quedan intercalados en el orden real.
  mkdirSync(logsDir, { recursive: true });
  const log = join(logsDir, `${name.replace(/[^\w.-]/g, '_')}.log`);
  const fd = openSync(log, 'w');
  let r;
  try { r = spawnSync(cmd, { cwd: root, shell: true, stdio: ['ignore', fd, fd], env: process.env }); }
  finally { closeSync(fd); }
  const out = readFileSync(log, 'utf8');
  const lines = out.split('\n').filter(Boolean);
  results[name] = { cmd, exit: r.status ?? -1, ms: Date.now() - t0 };
  const ok = r.status === 0;
  console.log(`${ok ? '✅' : '❌'} ${name} exit=${r.status} (${results[name].ms} ms) · ${cmd}`);
  if (process.env.SDD_VERBOSE === '1') console.log(out.trimEnd());
  if (ok) rmSync(log, { force: true });
  if (!ok) {
    failed = true;
    writeFileSync(log, `$ ${cmd}\nexit ${r.status}\n\n${out}`);
    if (process.env.SDD_VERBOSE !== '1') {
      if (lines.length > RED_LINES) console.log(`   … ${lines.length - RED_LINES} líneas antes; salida completa en ${log}`);
      console.log(lines.slice(-RED_LINES).join('\n'));
    }
    console.log(`   salida completa: ${log}`);
  }
}
const schemaAfter = snapshotSchemaFiles(root);
for (const rel of SCHEMA_GUARD_FILES) {
  const before = schemaBefore[rel];
  const after = schemaAfter[rel];
  if (before.exists !== after.exists || before.sha256 !== after.sha256) {
    const fmt = (s) => (s.exists ? s.sha256.slice(0, 8) : '(ausente)');
    console.error(
      `✖ Guardia de esquemas: ${rel} cambió durante sdd:verify (antes ${fmt(before)} → después ${fmt(after)})`,
    );
    failed = true;
  }
}
if (failed) {
  console.error('\n✖ Gate rojo o guardia de esquemas. No se emite recibo.');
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
  sensible,
  createdAt: new Date().toISOString(),
  gates: Object.fromEntries(Object.entries(results).map(([k, v]) => [k, { cmd: v.cmd, exit: v.exit, ms: v.ms }])),
};
mkdirSync(receiptDir, { recursive: true });
writeFileSync(receiptPath, JSON.stringify(receipt, null, 2) + '\n');

// 4) Bloque de evidencia para pegar en el checklist de la verificación (skill `verificacion`).
console.log('\n=== RECIBO SDD ===');
console.log(`tree ${tree}`);
console.log(`head ${head ?? '(sin HEAD)'}`);
for (const [k, v] of Object.entries(results)) console.log(`${k}: exit ${v.exit} · ${v.cmd}`);
console.log(`escrito ${receiptPath}`);
console.log('==================');
// Aviso en la salida (el agente sí la lee; los hooks de Cursor no pueden avisar antes de compactar).
console.log('▶ Unidad verificada. Si el chat ya es largo (20+ turnos, ~100k tokens o compactado): después del commit, dejá al día el documento y sugerí chat nuevo con el prompt listo (odd-kit → Chat largo).');
