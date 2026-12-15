// node --test .cursor/scripts/sdd/*.test.mjsgate.test.mjs
// Repo git temporal; ejercita sdd-gate.mjs en pre-commit, post-commit y pre-push.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync, existsSync, readFileSync, cpSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const EXPLORE_OK = '# e\n## Memoria previa consultada\n- sin resultados\n## Blast radius (codegraph)\n- sin .codegraph/\n## Propiedades del cambio\n- ok\n';
const PATHS = {
  specRequired: {
    paths: ['src/**/wallet/**', 'src/**/*.cron.ts', 'next.config.*'],
    diffPatterns: [{ regex: '@Cron\\(', reason: 'job periódico' }],
  },
  specsDir: 'specs',
  bypassLog: 'specs/_bypass.log',
  ignore: ['specs/**', '**/*.lock'],
};

function mkRepo() {
  const dir = mkdtempSync(join(tmpdir(), 'sdd-gate-'));
  const g = (...a) => execFileSync('git', a, { cwd: dir, encoding: 'utf8' }).trim();
  g('init', '-q'); g('config', 'user.email', 't@t'); g('config', 'user.name', 't');
  cpSync(here, join(dir, '.cursor', 'scripts', 'sdd'), { recursive: true });
  mkdirSync(join(dir, '.cursor'), { recursive: true });
  writeFileSync(join(dir, '.cursor', 'sdd.paths.json'), JSON.stringify(PATHS));
  writeFileSync(join(dir, '.gitignore'), '.sdd/\n');
  writeFileSync(join(dir, 'README.md'), 'x\n');
  g('add', '-A'); g('commit', '-q', '-m', 'init');
  const gate = (stage, input = '', env = {}, arg = null) =>
    spawnSync('node', [join(dir, '.cursor', 'scripts', 'sdd', 'sdd-gate.mjs'), stage, ...(arg ? [arg] : [])],
      { cwd: dir, encoding: 'utf8', input, env: { ...process.env, ...env } });
  const write = (rel, content) => { mkdirSync(dirname(join(dir, rel)), { recursive: true }); writeFileSync(join(dir, rel), content); };
  const approveSpec = (name, globs) => {
    write(`specs/${name}/explore.md`, EXPLORE_OK);
    write(`specs/${name}/spec.md`, `# s\n## Paths en scope\n${globs.map((x) => `- ${x}`).join('\n')}\n\nAprobado por dev: PENDIENTE\n`);
    gate('approve', '', {}, `specs/${name}`);
  };
  const fakeReceipt = () => { mkdirSync(join(dir, '.sdd'), { recursive: true }); writeFileSync(join(dir, '.sdd', 'receipt.json'), JSON.stringify({ version: 1, tree: g('write-tree') })); };
  return { dir, g, gate, write, approveSpec, fakeReceipt, done: () => rmSync(dir, { recursive: true, force: true }) };
}

test('sin señales → pasa', () => {
  const r = mkRepo();
  r.write('src/util.ts', 'export const a = 1;\n'); r.g('add', '-A');
  assert.equal(r.gate('pre-commit').status, 0);
  r.done();
});

test('path sensible sin spec → rechaza y nombra el comando', () => {
  const r = mkRepo();
  r.write('src/wallet/a.ts', 'x\n'); r.g('add', '-A');
  const p = r.gate('pre-commit');
  assert.equal(p.status, 1);
  assert.match(p.stderr, /src\/wallet\/a\.ts/);
  assert.match(p.stderr, /Corré sdd-explore/);
  r.done();
});

test('patrón en el contenido (@Cron) dispara aunque el path no esté listado', () => {
  const r = mkRepo();
  r.write('src/sync.ts', "@Cron('*/30 * * * *') run() {}\n"); r.g('add', '-A');
  const p = r.gate('pre-commit');
  assert.equal(p.status, 1);
  assert.match(p.stderr, /job periódico/);
  r.done();
});

test('spec sin aprobación → rechaza; con aprobación → pasa', () => {
  const r = mkRepo();
  r.write('src/wallet/a.ts', 'x\n');
  r.write('specs/f/explore.md', EXPLORE_OK);
  r.write('specs/f/spec.md', '# s\n## Paths en scope\n- src/**/wallet/**\n\nAprobado por dev: PENDIENTE\n');
  r.g('add', '-A');
  assert.equal(r.gate('pre-commit').status, 1);
  r.approveSpec('f', ['src/**/wallet/**']); r.g('add', '-A');
  assert.equal(r.gate('pre-commit').status, 0);
  r.done();
});

test('explore con una sola de las tres secciones → rechaza nombrando las que faltan', () => {
  const r = mkRepo();
  r.write('src/wallet/a.ts', 'x\n');
  r.approveSpec('f', ['src/**/wallet/**']);
  r.write('specs/f/explore.md', '# e\n## Propiedades del cambio\n- ok\n');
  r.g('add', '-A');
  const p = r.gate('pre-commit');
  assert.equal(p.status, 1);
  assert.match(p.stderr, /Memoria previa consultada/);
  assert.match(p.stderr, /Blast radius/);
  r.done();
});

test('commit con recibo válido → post-commit no registra bypass', () => {
  const r = mkRepo();
  r.write('src/wallet/a.ts', 'x\n'); r.approveSpec('f', ['src/**/wallet/**']); r.g('add', '-A');
  r.fakeReceipt(); r.g('commit', '-q', '-m', 'ok');
  assert.equal(r.gate('post-commit').status, 0);
  assert.ok(!existsSync(join(r.dir, 'specs', '_bypass.log')));
  r.done();
});

test('--no-verify sobre señal → post-commit registra bypass con hash y motivo; pre-push lo lista', () => {
  const r = mkRepo();
  r.write('src/wallet/a.ts', 'x\n'); r.g('add', '-A');
  r.g('commit', '-q', '-m', 'bypass', '--no-verify');
  r.gate('post-commit', '', { SDD_BYPASS_REASON: 'hotfix' });
  const log = readFileSync(join(r.dir, 'specs', '_bypass.log'), 'utf8');
  assert.match(log, new RegExp(r.g('rev-parse', 'HEAD').slice(0, 10)));
  assert.match(log, /motivo="hotfix"/);
  const head = r.g('rev-parse', 'HEAD');
  const p = r.gate('pre-push', `refs/heads/main ${head} refs/heads/main ${'0'.repeat(40)}\n`);
  assert.equal(p.status, 1); // el rango sigue sin spec aprobada
  assert.match(p.stderr, /src\/wallet\/a\.ts/);
  r.done();
});

test('commit sin señales con --no-verify → no se registra (ruido cero)', () => {
  const r = mkRepo();
  r.write('src/util.ts', 'x\n'); r.g('add', '-A');
  r.g('commit', '-q', '-m', 'trivial', '--no-verify');
  r.gate('post-commit');
  assert.ok(!existsSync(join(r.dir, 'specs', '_bypass.log')));
  r.done();
});

test('spec con ADR: proposed → rechaza; accepted → pasa', () => {
  const r = mkRepo();
  r.write('src/wallet/a.ts', 'x\n');
  r.approveSpec('f', ['src/**/wallet/**']);
  r.write('specs/f/spec.md', readFileSync(join(r.dir, 'specs/f/spec.md'), 'utf8') + 'ADR: decisions/0001-x.md\n');
  r.gate('approve', '', {}, 'specs/f'); // editar el spec invalida el hash -> re-aprobar
  r.write('decisions/0001-x.md', '---\nstatus: proposed\n---\n# 0001\n');
  r.g('add', '-A');
  const p = r.gate('pre-commit');
  assert.equal(p.status, 1);
  assert.match(p.stderr, /accepted/);
  r.write('decisions/0001-x.md', '---\nstatus: accepted\n---\n# 0001\n'); r.g('add', '-A');
  assert.equal(r.gate('pre-commit').status, 0);
  r.done();
});

test('spec y explore con CRLF (Windows) → pasa igual', () => {
  const r = mkRepo();
  r.write('src/wallet/a.ts', 'x\n');
  r.write('specs/f/explore.md', EXPLORE_OK.replace(/\n/g, '\r\n'));
  r.write('specs/f/spec.md', '# s\r\n## Paths en scope\r\n- src/**/wallet/**\r\n\r\nAprobado por dev: PENDIENTE\r\n');
  r.gate('approve', '', {}, 'specs/f');
  r.g('add', '-A');
  const p = r.gate('pre-commit');
  assert.equal(p.status, 0, p.stderr);
  r.done();
});

test('"## Paths en scope" como última sección, con espacios finales → pasa', () => {
  const r = mkRepo();
  r.write('src/wallet/a.ts', 'x\n');
  r.write('specs/f/explore.md', EXPLORE_OK);
  r.write('specs/f/spec.md', '# s\n\n## Paths en scope  \n- `src/**/wallet/**`  \n\nAprobado por dev: PENDIENTE\n');
  r.gate('approve', '', {}, 'specs/f');
  r.g('add', '-A');
  const p = r.gate('pre-commit');
  assert.equal(p.status, 0, p.stderr);
  r.done();
});

test('fecha puesta a mano sin hash (spec forjada) → rechaza', () => {
  const r = mkRepo();
  r.write('src/wallet/a.ts', 'x\n');
  r.write('specs/f/explore.md', EXPLORE_OK);
  r.write('specs/f/spec.md', '# s\n## Paths en scope\n- src/**/wallet/**\n\nAprobado por dev: 2026-09-19\n');
  r.g('add', '-A');
  const p = r.gate('pre-commit');
  assert.equal(p.status, 1);
  assert.match(p.stderr, /aprobación válida/);
  r.done();
});

test('editar el spec después de aprobar invalida el hash → rechaza', () => {
  const r = mkRepo();
  r.write('src/wallet/a.ts', 'x\n');
  r.approveSpec('f', ['src/**/wallet/**']);
  const specPath = join(r.dir, 'specs/f/spec.md');
  writeFileSync(specPath, readFileSync(specPath, 'utf8').replace('# s', '# s ampliado'));
  r.g('add', '-A');
  assert.equal(r.gate('pre-commit').status, 1);
  r.gate('approve', '', {}, 'specs/f'); r.g('add', '-A');
  assert.equal(r.gate('pre-commit').status, 0);
  r.done();
});

test('glob demasiado ancho (src/**) → no cubre y rechaza nombrándolo', () => {
  const r = mkRepo();
  r.write('src/wallet/a.ts', 'x\n');
  r.approveSpec('f', ['src/**']);
  r.g('add', '-A');
  const p = r.gate('pre-commit');
  assert.equal(p.status, 1);
  assert.match(p.stderr, /demasiado anchos|ninguna specs/);
  r.done();
});

test('path literal en la raíz cubre aunque tenga 1 segmento (next.config.ts)', () => {
  const r = mkRepo();
  r.write('next.config.ts', 'export default {};\n');
  r.approveSpec('f', ['next.config.ts']);
  r.g('add', '-A');
  const p = r.gate('pre-commit');
  assert.equal(p.status, 0, p.stderr);
  r.done();
});

test('spec cerrada movida a specs/_done → deja de aprobar', () => {
  const r = mkRepo();
  r.write('src/wallet/a.ts', 'x\n');
  r.approveSpec('f', ['src/**/wallet/**']);
  r.g('add', '-A');
  assert.equal(r.gate('pre-commit').status, 0);
  mkdirSync(join(r.dir, 'specs', '_done'), { recursive: true });
  execFileSync('node', ['-e', `require('fs').renameSync('${join(r.dir,'specs','f').replace(/\\/g,'/')}','${join(r.dir,'specs','_done','f').replace(/\\/g,'/')}')`]);
  assert.equal(r.gate('pre-commit').status, 1);
  r.done();
});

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

test('spec ya verificada ("listo para archivar") no aprueba cambios nuevos: hay que archivarla', () => {
  const r = mkRepo();
  r.write('src/wallet/a.ts', 'x\n'); r.approveSpec('f', ['src/**/wallet/**']);
  r.write('specs/f/verify.md', '# verify\nVeredicto: listo para archivar\n');
  r.g('add', '-A');
  const res = r.gate('pre-commit');
  assert.equal(res.status, 1);
  assert.match(res.stderr, /ya está verificada/);
  r.done();
});

test('sellado sin terminal queda marcado como "sellado por agente" y sigue siendo válido', () => {
  const r = mkRepo();
  r.write('src/wallet/a.ts', 'x\n'); r.approveSpec('f', ['src/**/wallet/**']); r.g('add', '-A');
  assert.match(readFileSync(join(r.dir, 'specs/f/spec.md'), 'utf8'), /\(sellado por agente\)/);
  r.done();
});
