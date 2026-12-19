// node --test .cursor/scripts/sdd/*.test.mjs
// Repo git temporal; ejercita sdd-gate.mjs sobre documentos ODD (odd/tasks/<feature>.md).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync, existsSync, readFileSync, cpSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const PATHS = {
  specRequired: {
    paths: ['src/**/wallet/**', 'src/**/*.cron.ts', 'next.config.*'],
    diffPatterns: [{ regex: '@Cron\\(', reason: 'job periódico' }],
  },
  featuresDir: 'odd/tasks',
  bypassLog: 'odd/tasks/_bypass.log',
  ignore: ['odd/**', '**/*.lock'],
};
const SPECS = '## Specs\n- S1: el saldo nunca queda negativo\n\n## Tasks\n- T1 (S1) inline pendiente\n\n## Log\n- L1: "pedido original"\n';

function mkRepo() {
  const dir = mkdtempSync(join(tmpdir(), 'odd-gate-'));
  const g = (...a) => execFileSync('git', a, { cwd: dir, encoding: 'utf8' }).trim();
  g('init', '-q'); g('config', 'user.email', 't@t'); g('config', 'user.name', 't');
  cpSync(here, join(dir, '.cursor', 'scripts', 'sdd'), { recursive: true });
  writeFileSync(join(dir, '.cursor', 'sdd.paths.json'), JSON.stringify(PATHS));
  writeFileSync(join(dir, '.cursor', 'sdd.readproof.json'), JSON.stringify({ required: {} }));
  writeFileSync(join(dir, '.gitignore'), '.sdd/\n');
  writeFileSync(join(dir, 'README.md'), 'x\n');
  g('add', '-A'); g('commit', '-q', '-m', 'init');
  const run = (args, { input = '', env = {} } = {}) =>
    spawnSync('node', [join(dir, '.cursor', 'scripts', 'sdd', 'sdd-gate.mjs'), ...args],
      { cwd: dir, encoding: 'utf8', input, env: { ...process.env, ...env } });
  const gate = (stage, input = '', env = {}) => run([stage], { input, env });
  const write = (rel, content) => { mkdirSync(dirname(join(dir, rel)), { recursive: true }); writeFileSync(join(dir, rel), content); };
  const doc = (name, { paths, estado = 'abierta', extra = '', specs = SPECS } = {}) =>
    write(`odd/tasks/${name}.md`, `# ${name}\nObjetivo: x\nPaths: ${paths.join(', ')}\nEstado: ${estado}\n${extra}Aprobado por dev: PENDIENTE\n\n${specs}`);
  const approve = (name, quote = 'dale, aprobado') => run(['approve', `odd/tasks/${name}.md`, '--dev-dijo', quote]);
  const approved = (name, opts) => { doc(name, opts); const a = approve(name); assert.equal(a.status, 0, a.stderr); };
  const fakeReceipt = () => { mkdirSync(join(dir, '.sdd'), { recursive: true }); writeFileSync(join(dir, '.sdd', 'receipt.json'), JSON.stringify({ version: 1, tree: g('write-tree') })); };
  const read = (rel) => readFileSync(join(dir, rel), 'utf8');
  return { dir, g, run, gate, write, doc, approve, approved, fakeReceipt, read, done: () => rmSync(dir, { recursive: true, force: true }) };
}

test('sin señales → pasa', () => {
  const r = mkRepo();
  r.write('src/util.ts', 'x\n'); r.g('add', '-A');
  assert.equal(r.gate('pre-commit').status, 0);
  r.done();
});

test('zona sensible sin documento ODD → rechaza y nombra el comando', () => {
  const r = mkRepo();
  r.write('src/wallet/a.ts', 'x\n'); r.g('add', '-A');
  const p = r.gate('pre-commit');
  assert.equal(p.status, 1);
  assert.match(p.stderr, /ningún odd\/tasks\/\*\.md abierto/);
  assert.match(p.stderr, /sdd-gate\.mjs approve/);
  r.done();
});

test('patrón en el contenido (@Cron) dispara aunque el path no esté listado', () => {
  const r = mkRepo();
  r.write('src/jobs/x.ts', '@Cron("* * * * *")\n'); r.g('add', '-A');
  assert.equal(r.gate('pre-commit').status, 1);
  r.done();
});

test('documento sin aprobar → rechaza; aprobado → pasa', () => {
  const r = mkRepo();
  r.write('src/wallet/a.ts', 'x\n'); r.doc('f', { paths: ['src/**/wallet/**'] }); r.g('add', '-A');
  const p = r.gate('pre-commit');
  assert.equal(p.status, 1);
  assert.match(p.stderr, /sin aprobación válida/);
  r.approve('f'); r.g('add', '-A');
  const q = r.gate('pre-commit');
  assert.equal(q.status, 0, q.stderr);
  r.done();
});

test('desde un agente (sin terminal) aprobar exige --dev-dijo y deja la cita escrita', () => {
  const r = mkRepo();
  r.doc('f', { paths: ['src/**/wallet/**'] });
  const sin = r.run(['approve', 'odd/tasks/f.md']);
  assert.equal(sin.status, 2);
  assert.match(sin.stderr, /--dev-dijo/);
  assert.equal(r.approve('f', 'apruebo la billetera').status, 0);
  assert.match(r.read('odd/tasks/f.md'), /\(sellado por agente; dev dijo: "apruebo la billetera"\)/);
  r.done();
});

test('la aprobación sella solo ## Specs: Tasks y Log crecen sin re-aprobar; cambiar Specs la invalida', () => {
  const r = mkRepo();
  r.write('src/wallet/a.ts', 'x\n'); r.approved('f', { paths: ['src/**/wallet/**'] });
  r.write('odd/tasks/f.md', r.read('odd/tasks/f.md') + '- L2: recibo verde\n');
  r.g('add', '-A');
  assert.equal(r.gate('pre-commit').status, 0);
  r.write('odd/tasks/f.md', r.read('odd/tasks/f.md').replace('nunca queda negativo', 'puede quedar negativo'));
  r.g('add', '-A');
  const p = r.gate('pre-commit');
  assert.equal(p.status, 1);
  assert.match(p.stderr, /sin aprobación válida/);
  r.done();
});

test('aprobación puesta a mano sin hash válido (forjada) → rechaza', () => {
  const r = mkRepo();
  r.write('src/wallet/a.ts', 'x\n');
  r.doc('f', { paths: ['src/**/wallet/**'] });
  r.write('odd/tasks/f.md', r.read('odd/tasks/f.md').replace('Aprobado por dev: PENDIENTE', 'Aprobado por dev: 2026-01-01 sha256:000000000000'));
  r.g('add', '-A');
  assert.equal(r.gate('pre-commit').status, 1);
  r.done();
});

test('feature cerrada ya no cubre cambios nuevos', () => {
  const r = mkRepo();
  r.write('src/wallet/a.ts', 'x\n'); r.approved('f', { paths: ['src/**/wallet/**'], estado: 'cerrada' }); r.g('add', '-A');
  const p = r.gate('pre-commit');
  assert.equal(p.status, 1);
  assert.match(p.stderr, /está cerrada/);
  r.done();
});

test('glob demasiado ancho (src/**) → no cubre y rechaza', () => {
  const r = mkRepo();
  r.write('src/wallet/a.ts', 'x\n'); r.approved('f', { paths: ['src/**'] }); r.g('add', '-A');
  assert.equal(r.gate('pre-commit').status, 1);
  r.done();
});

test('path literal en la raíz cubre aunque tenga 1 segmento (next.config.ts)', () => {
  const r = mkRepo();
  r.write('next.config.ts', 'x\n'); r.approved('f', { paths: ['next.config.ts'] }); r.g('add', '-A');
  const p = r.gate('pre-commit');
  assert.equal(p.status, 0, p.stderr);
  r.done();
});

test('ADR: proposed → rechaza; accepted → pasa', () => {
  const r = mkRepo();
  r.write('src/wallet/a.ts', 'x\n');
  r.write('decisions/0001-x.md', 'status: proposed\n');
  r.approved('f', { paths: ['src/**/wallet/**'], extra: 'ADR: decisions/0001-x.md\n' }); r.g('add', '-A');
  assert.equal(r.gate('pre-commit').status, 1);
  r.write('decisions/0001-x.md', 'status: accepted\n'); r.g('add', '-A');
  assert.equal(r.gate('pre-commit').status, 0);
  r.done();
});

test('documento con CRLF (Windows) → pasa igual', () => {
  const r = mkRepo();
  r.write('src/wallet/a.ts', 'x\n'); r.approved('f', { paths: ['src/**/wallet/**'] });
  r.write('odd/tasks/f.md', r.read('odd/tasks/f.md').replace(/\n/g, '\r\n'));
  r.g('add', '-A');
  const p = r.gate('pre-commit');
  assert.equal(p.status, 0, p.stderr);
  r.done();
});

test('commit con recibo válido → post-commit no registra bypass', () => {
  const r = mkRepo();
  r.write('src/wallet/a.ts', 'x\n'); r.approved('f', { paths: ['src/**/wallet/**'] }); r.g('add', '-A');
  r.fakeReceipt(); r.g('commit', '-q', '-m', 'ok');
  assert.equal(r.gate('post-commit').status, 0);
  assert.ok(!existsSync(join(r.dir, 'odd', 'tasks', '_bypass.log')));
  r.done();
});

test('--no-verify sobre zona sensible → post-commit registra bypass; pre-push lo lista', () => {
  const r = mkRepo();
  r.write('src/wallet/a.ts', 'x\n'); r.g('add', '-A');
  r.g('commit', '-q', '-m', 'bypass', '--no-verify');
  r.gate('post-commit', '', { SDD_BYPASS_REASON: 'hotfix' });
  const log = r.read('odd/tasks/_bypass.log');
  assert.match(log, new RegExp(r.g('rev-parse', 'HEAD').slice(0, 10)));
  assert.match(log, /motivo="hotfix"/);
  const head = r.g('rev-parse', 'HEAD');
  const p = r.gate('pre-push', `refs/heads/main ${head} refs/heads/main ${'0'.repeat(40)}\n`);
  assert.equal(p.status, 1);
  assert.match(p.stderr, /src\/wallet\/a\.ts/);
  r.done();
});

test('commit sin señales con --no-verify → no se registra (ruido cero)', () => {
  const r = mkRepo();
  r.write('src/util.ts', 'x\n'); r.g('add', '-A');
  r.g('commit', '-q', '-m', 'trivial', '--no-verify');
  r.gate('post-commit');
  assert.ok(!existsSync(join(r.dir, 'odd', 'tasks', '_bypass.log')));
  r.done();
});

test('sensible: exit 10 si lo stageado toca zona sensible, 0 si no', () => {
  const r = mkRepo();
  r.write('src/util.ts', 'x\n'); r.g('add', '-A');
  assert.equal(r.gate('sensible').status, 0);
  r.write('src/wallet/a.ts', 'x\n'); r.g('add', '-A');
  assert.equal(r.gate('sensible').status, 10);
  r.done();
});

test('status lista abiertas, marca las selladas por agente y no cuenta las cerradas', () => {
  const r = mkRepo();
  r.approved('billetera', { paths: ['src/**/wallet/**'] });
  r.doc('vieja', { paths: ['src/**/wallet/**'], estado: 'cerrada' });
  const s = r.gate('status');
  assert.match(s.stdout, /billetera\s+aprobada \(sellada por agente\)/);
  assert.doesNotMatch(s.stdout, /vieja\s/);
  assert.match(s.stdout, /1 cerradas/);
  r.done();
});

// Ronda 6 (local): el gate corre git diff en memoria; estos tres tests dependen del
// maxBuffer de 16 MiB que este repo le agregó a sdd-gate.mjs y el kit no trae.
test('pre-push con rango grande (>1 MiB) no da ENOBUFS', () => {
  const r = mkRepo();
  const base = r.g('rev-parse', 'HEAD');
  r.write('src/util-grande.ts', `${'a'.repeat(120)}\n`.repeat(12000));
  r.g('add', '-A'); r.g('commit', '-q', '-m', 'grande');
  const local = r.g('rev-parse', 'HEAD');
  const p = r.gate('pre-push', `refs/heads/main ${local} refs/heads/main ${base}\n`);
  assert.equal(p.status, 0, p.stderr);
  assert.doesNotMatch(p.stderr, /ENOBUFS/);
  r.done();
});

test('rango grande con patrón sensible sigue bloqueando (fail-closed intacto)', () => {
  const r = mkRepo();
  const base = r.g('rev-parse', 'HEAD');
  r.write('src/sync-grande.ts', `@Cron('*/5 * * * *')\n${'b'.repeat(120)}\n`.repeat(1) + `${'b'.repeat(120)}\n`.repeat(12000));
  r.g('add', '-A'); r.g('commit', '-q', '-m', 'grande-sensible');
  const local = r.g('rev-parse', 'HEAD');
  const p = r.gate('pre-push', `refs/heads/main ${local} refs/heads/main ${base}\n`);
  assert.equal(p.status, 1);
  assert.match(p.stderr, /job periódico/);
  assert.doesNotMatch(p.stderr, /ENOBUFS/);
  r.done();
});

test('desborde del buffer falla cerrado', () => {
  const r = mkRepo();
  const base = r.g('rev-parse', 'HEAD');
  r.write('src/enorme.txt', 'c'.repeat(17 * 1024 * 1024));
  r.g('add', '-A'); r.g('commit', '-q', '-m', 'enorme');
  const local = r.g('rev-parse', 'HEAD');
  const p = r.gate('pre-push', `refs/heads/main ${local} refs/heads/main ${base}\n`);
  assert.notEqual(p.status, 0);
  r.done();
});

// ---------- Ronda 10.6: pre-push con features ya cerradas ----------
// Flujo real: documento abierto y aprobado → commits de la feature → se cierra → recién se pushea.
function cerrar(r, name) {
  r.write(`odd/tasks/${name}.md`, r.read(`odd/tasks/${name}.md`).replace('Estado: abierta', 'Estado: cerrada'));
  r.g('add', '-A'); r.g('commit', '-q', '-m', `docs(odd): cerrar ${name}`);
}
const pushRange = (r, base) => r.gate('pre-push', `refs/heads/main ${r.g('rev-parse', 'HEAD')} refs/heads/main ${base}\n`);

test('pre-push: feature commiteada con su documento abierto y cerrada antes del push → pasa', () => {
  const r = mkRepo();
  const base = r.g('rev-parse', 'HEAD');
  r.approved('wallet', { paths: ['src/**/wallet/**'] });
  r.write('src/wallet/a.ts', 'x\n'); r.g('add', '-A'); r.g('commit', '-q', '-m', 'feat: wallet');
  r.write('src/wallet/b.ts', 'y\n'); r.g('add', '-A'); r.g('commit', '-q', '-m', 'feat: wallet 2');
  cerrar(r, 'wallet');
  const p = pushRange(r, base);
  assert.equal(p.status, 0, p.stderr);
  assert.match(p.stdout, /cerradas, commiteadas mientras estaban abiertas: wallet/);
  r.done();
});

test('pre-push: commit que toca la zona DESPUÉS de cerrar el documento → bloquea', () => {
  const r = mkRepo();
  const base = r.g('rev-parse', 'HEAD');
  r.approved('wallet', { paths: ['src/**/wallet/**'] });
  r.write('src/wallet/a.ts', 'x\n'); r.g('add', '-A'); r.g('commit', '-q', '-m', 'feat: wallet');
  cerrar(r, 'wallet');
  r.write('src/wallet/a.ts', 'cambio tarde\n'); r.g('add', '-A'); r.g('commit', '-q', '--no-verify', '-m', 'fix: tarde');
  const p = pushRange(r, base);
  assert.equal(p.status, 1);
  assert.match(p.stderr, /está cerrada \(hay commits de este rango/);
  r.done();
});

test('pre-push: commit sensible ANTES de que existiera el documento (bypass) → bloquea aunque después se cierre', () => {
  const r = mkRepo();
  const base = r.g('rev-parse', 'HEAD');
  r.write('src/wallet/a.ts', 'x\n'); r.g('add', '-A'); r.g('commit', '-q', '--no-verify', '-m', 'feat: sin documento');
  r.approved('wallet', { paths: ['src/**/wallet/**'] });
  r.g('add', '-A'); r.g('commit', '-q', '-m', 'docs(odd): documento tardío');
  cerrar(r, 'wallet');
  assert.equal(pushRange(r, base).status, 1);
  r.done();
});

test('pre-push: documento cerrado que nunca se aprobó → no cubre', () => {
  const r = mkRepo();
  const base = r.g('rev-parse', 'HEAD');
  r.doc('wallet', { paths: ['src/**/wallet/**'] });
  r.write('src/wallet/a.ts', 'x\n'); r.g('add', '-A'); r.g('commit', '-q', '--no-verify', '-m', 'feat: wallet');
  cerrar(r, 'wallet');
  assert.equal(pushRange(r, base).status, 1);
  r.done();
});

test('pre-push: documento cerrado y después reabierto y vuelto a cerrar → cubre solo hasta el último cierre', () => {
  const r = mkRepo();
  const base = r.g('rev-parse', 'HEAD');
  r.approved('wallet', { paths: ['src/**/wallet/**'] });
  r.write('src/wallet/a.ts', 'x\n'); r.g('add', '-A'); r.g('commit', '-q', '-m', 'feat: wallet');
  cerrar(r, 'wallet');
  r.write('odd/tasks/wallet.md', r.read('odd/tasks/wallet.md').replace('Estado: cerrada', 'Estado: abierta'));
  r.g('add', '-A'); r.g('commit', '-q', '-m', 'docs(odd): reabrir');
  r.write('src/wallet/a.ts', 'segunda vuelta\n'); r.g('add', '-A'); r.g('commit', '-q', '-m', 'feat: wallet 2');
  cerrar(r, 'wallet');
  assert.equal(pushRange(r, base).status, 0);
  r.done();
});

test('pre-commit: un documento cerrado sigue sin cubrir cambios nuevos (sin cambios en esta ronda)', () => {
  const r = mkRepo();
  r.approved('wallet', { paths: ['src/**/wallet/**'] });
  r.g('add', '-A'); r.g('commit', '-q', '-m', 'docs');
  cerrar(r, 'wallet');
  r.write('src/wallet/a.ts', 'nuevo\n'); r.g('add', '-A');
  const p = r.gate('pre-commit');
  assert.equal(p.status, 1);
  assert.match(p.stderr, /está cerrada: abrí un documento ODD nuevo/);
  r.done();
});

test('pre-push: el mismo archivo sensible tocado por DOS features cerradas, cada una en su momento → pasa', () => {
  const r = mkRepo();
  const base = r.g('rev-parse', 'HEAD');
  r.approved('wallet-saldo', { paths: ['src/**/wallet/**'] });
  r.write('src/wallet/a.ts', 'saldo\n'); r.g('add', '-A'); r.g('commit', '-q', '-m', 'feat: saldo');
  cerrar(r, 'wallet-saldo');
  r.approved('wallet-limites', { paths: ['src/**/wallet/**'] });
  r.write('src/wallet/a.ts', 'limites\n'); r.g('add', '-A'); r.g('commit', '-q', '-m', 'feat: limites');
  cerrar(r, 'wallet-limites');
  const p = pushRange(r, base);
  assert.equal(p.status, 0, p.stderr);
  assert.match(p.stdout, /wallet-saldo/);
  assert.match(p.stdout, /wallet-limites/);
  r.done();
});

test('pre-push: dos features cerradas, pero un commit entre medio sin documento abierto → bloquea', () => {
  const r = mkRepo();
  const base = r.g('rev-parse', 'HEAD');
  r.approved('wallet-saldo', { paths: ['src/**/wallet/**'] });
  r.write('src/wallet/a.ts', 'saldo\n'); r.g('add', '-A'); r.g('commit', '-q', '-m', 'feat: saldo');
  cerrar(r, 'wallet-saldo');
  r.write('src/wallet/a.ts', 'sin documento\n'); r.g('add', '-A'); r.g('commit', '-q', '--no-verify', '-m', 'fix: suelto');
  r.approved('wallet-limites', { paths: ['src/**/wallet/**'] });
  r.write('src/wallet/a.ts', 'limites\n'); r.g('add', '-A'); r.g('commit', '-q', '-m', 'feat: limites');
  cerrar(r, 'wallet-limites');
  assert.equal(pushRange(r, base).status, 1);
  r.done();
});

test('pre-push: feature hecha en su rama, cerrada ahí y mergeada a main con --no-ff → pasa', () => {
  const r = mkRepo();
  const base = r.g('rev-parse', 'HEAD');
  r.g('checkout', '-q', '-b', 'feature/wallet');
  r.approved('wallet', { paths: ['src/**/wallet/**'] });
  r.write('src/wallet/a.ts', 'x\n'); r.g('add', '-A'); r.g('commit', '-q', '-m', 'feat: wallet');
  cerrar(r, 'wallet');
  r.g('checkout', '-q', '-');
  r.write('src/otro.ts', 'main sigue\n'); r.g('add', '-A'); r.g('commit', '-q', '-m', 'chore: main avanza');
  r.g('merge', '-q', '--no-ff', '-m', 'merge: wallet', 'feature/wallet');
  const p = pushRange(r, base);
  assert.equal(p.status, 0, p.stderr);
  r.done();
});

test('pre-push: merge que resuelve un conflicto en la zona sensible DESPUÉS del cierre → bloquea', () => {
  const r = mkRepo();
  r.write('src/wallet/a.ts', 'base\n'); r.g('add', '-A'); r.g('commit', '-q', '--no-verify', '-m', 'base previa');
  const base = r.g('rev-parse', 'HEAD');
  r.g('checkout', '-q', '-b', 'feature/wallet');
  r.approved('wallet', { paths: ['src/**/wallet/**'] });
  r.write('src/wallet/a.ts', 'rama\n'); r.g('add', '-A'); r.g('commit', '-q', '-m', 'feat: wallet');
  cerrar(r, 'wallet');
  r.g('checkout', '-q', '-');
  r.write('src/wallet/a.ts', 'main\n'); r.g('add', '-A'); r.g('commit', '-q', '--no-verify', '-m', 'main toca lo mismo');
  try { r.g('merge', '-q', '--no-ff', '-m', 'merge: wallet', 'feature/wallet'); } catch { /* conflicto esperado */ }
  r.write('src/wallet/a.ts', 'resuelto a mano\n'); r.g('add', '-A'); r.g('commit', '-q', '--no-verify', '-m', 'merge: wallet');
  assert.equal(pushRange(r, base).status, 1);
  r.done();
});
