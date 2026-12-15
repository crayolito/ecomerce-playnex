// wt.test.mjs — worktrees del kit: tope, choques, slot (puerto + BD), cierre y limpieza.
// Cada test arma un repo git temporal con el kit en scripts/sdd y ejercita wt.mjs / verify-receipt.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { globsOverlap, withDbName } from './wt-lib.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const CITA = ['--dev-dijo', 'abrí la de pagos en paralelo'];

function mkRepo(wtCfg = {}) {
  const base = mkdtempSync(join(tmpdir(), 'sdd-wt-'));
  const dir = join(base, 'app');
  mkdirSync(dir);
  const g = (...a) => execFileSync('git', a, { cwd: dir, encoding: 'utf8' }).trim();
  g('init', '-q', '-b', 'main');
  g('config', 'user.email', 't@t');
  g('config', 'user.name', 't');
  cpSync(here, join(dir, 'scripts', 'sdd'), { recursive: true });
  writeFileSync(join(dir, '.gitignore'), '.sdd/\n.env\n');
  mkdirSync(join(dir, '.cursor'), { recursive: true });
  writeFileSync(join(dir, '.cursor', 'sdd.receipt.json'), JSON.stringify({
    gates: { port: 'node -e "process.exit(process.env.PORT ? 0 : 7)"' }, budget: { maxLines: 400 },
  }));
  writeFileSync(join(dir, '.cursor', 'sdd.worktrees.json'), JSON.stringify({
    max: 2, install: '', copy: ['.env'], hotspots: ['package.json'], ...wtCfg,
  }));
  writeFileSync(join(dir, '.env'), 'DATABASE_URL_TEST=postgres://u:p@127.0.0.1:5433/playnex_test?sslmode=disable\nOTRA=1\n');
  mkdirSync(join(dir, 'src', 'features', 'wallet'), { recursive: true });
  mkdirSync(join(dir, 'src', 'features', 'catalogo'), { recursive: true });
  writeFileSync(join(dir, 'src', 'features', 'wallet', 'w.ts'), 'w\n');
  writeFileSync(join(dir, 'src', 'features', 'catalogo', 'c.ts'), 'c\n');
  writeFileSync(join(dir, 'package.json'), '{}\n');
  g('add', '-A');
  g('commit', '-q', '-m', 'init');
  const wt = (args, cwd = dir, env = {}) =>
    spawnSync('node', [join(dir, 'scripts', 'sdd', 'wt.mjs'), ...args], { cwd, encoding: 'utf8', env: { ...process.env, ...env } });
  const reg = () => JSON.parse(readFileSync(join(dir, '.git', 'sdd-worktrees.json'), 'utf8')).entries;
  return { base, dir, g, wt, reg, done: () => rmSync(base, { recursive: true, force: true }) };
}

test('globs: se pisan si uno acepta un path del otro; distintos no', () => {
  assert.ok(globsOverlap('src/features/wallet/**', '**/features/wallet/**'));
  assert.ok(globsOverlap('src/features/**', 'src/features/wallet/x.ts'));
  assert.ok(!globsOverlap('src/features/wallet/**', 'src/features/catalogo/**'));
  assert.equal(withDbName('postgres://u:p@h:5433/playnex_test?sslmode=disable', 'playnex_s1_test'),
    'postgres://u:p@h:5433/playnex_s1_test?sslmode=disable');
});

test('new sin la cita del dev → no crea nada (exit 2)', () => {
  const r = mkRepo();
  const v = r.wt(['new', 'pagos', '--paths', 'src/features/wallet/**']);
  assert.equal(v.status, 2);
  assert.match(v.stderr, /autorización del dev/);
  assert.equal(r.g('worktree', 'list').split('\n').length, 1);
  r.done();
});

test('new crea worktree + rama + slot con puerto, y lo deja en el log de bypass', () => {
  const r = mkRepo();
  const v = r.wt(['new', 'pagos', '--paths', 'src/features/wallet/**', ...CITA]);
  assert.equal(v.status, 0, v.stderr);
  const e = r.reg().pagos;
  assert.equal(e.slot, 1);
  assert.equal(e.port, 3001);
  assert.equal(e.branch, 'feat/pagos');
  const st = r.wt(['status']);
  assert.doesNotMatch(st.stdout, /ya mergeada/, 'recién creada no es "mergeada"');
  assert.match(st.stdout, /sin commits propios/);
  assert.ok(existsSync(join(e.path, 'src', 'features', 'wallet', 'w.ts')));
  assert.ok(existsSync(join(e.path, '.env')), 'copia el .env ignorado');
  assert.match(readFileSync(join(r.dir, '.git', 'sdd-worktrees.log'), 'utf8'), /new feature=pagos slot=1 .*dev dijo: "abrí la de pagos/);
  assert.equal(r.g('status', '--porcelain'), '', 'abrir un worktree no ensucia el repo principal (otro agente puede estar ahí)');
  r.done();
});

test('tope: con max alcanzado el siguiente new se rechaza (exit 3)', () => {
  const r = mkRepo();
  assert.equal(r.wt(['new', 'pagos', '--paths', 'src/features/wallet/**', ...CITA]).status, 0);
  assert.equal(r.wt(['new', 'catalogo', '--paths', 'src/features/catalogo/**', ...CITA]).status, 0);
  const v = r.wt(['new', 'tercera', '--paths', 'src/features/otra/**', ...CITA]);
  assert.equal(v.status, 3);
  assert.match(v.stderr, /Tope alcanzado: 2\/2/);
  r.done();
});

test('choque de paths con una feature abierta → en fila; con --forzar del dev pasa y queda en el log', () => {
  const r = mkRepo();
  assert.equal(r.wt(['new', 'pagos', '--paths', 'src/features/wallet/**', ...CITA]).status, 0);
  const v = r.wt(['new', 'wallet2', '--paths', '**/features/wallet/**', ...CITA]);
  assert.equal(v.status, 3);
  assert.match(v.stderr, /se pisa con src\/features\/wallet/);
  const dot = r.wt(['new', 'wallet3', '--paths', './src/features/wallet/x/**', ...CITA]);
  assert.equal(dot.status, 3, 'el mismo path escrito con ./ no esquiva el choque');
  const f = r.wt(['new', 'wallet2', '--paths', '**/features/wallet/**', ...CITA, '--forzar', 'dale igual, yo mergeo']);
  assert.equal(f.status, 0, f.stderr);
  assert.match(readFileSync(join(r.reg().wallet2.path, 'odd', 'tasks', '_bypass.log'), 'utf8'), /FORZADO feature=wallet2 .*dev dijo: "dale igual/);
  assert.equal(r.g('status', '--porcelain'), '');
  r.done();
});

test('archivos calientes: si una feature ya tocó package.json, otra que lo declara espera', () => {
  const r = mkRepo();
  assert.equal(r.wt(['new', 'pagos', '--paths', 'src/features/wallet/**', ...CITA]).status, 0);
  const p = r.reg().pagos.path;
  writeFileSync(join(p, 'package.json'), '{"x":1}\n');
  execFileSync('git', ['commit', '-qam', 'dep'], { cwd: p });
  const v = r.wt(['new', 'catalogo', '--paths', 'src/features/catalogo/**', '--hotspots', ...CITA]);
  assert.equal(v.status, 3);
  assert.match(v.stderr, /archivos calientes/);
  r.done();
});

test('BD por slot: sin db.create configurado, new se niega (no comparte la BD en silencio)', () => {
  const r = mkRepo({ db: { env: ['DATABASE_URL_TEST'], name: 'playnex_s{slot}_test' } });
  const v = r.wt(['new', 'pagos', '--paths', 'src/features/wallet/**', ...CITA]);
  assert.equal(v.status, 2);
  assert.match(v.stderr, /Aislamiento de BD sin configurar/);
  r.done();
});

test('BD por slot: reescribe la URL en el .env del worktree y corre create con el nombre del slot', () => {
  const r = mkRepo({ db: { env: ['DATABASE_URL_TEST'], name: 'playnex_s{slot}_test', create: 'node -e "require(\'fs\').writeFileSync(\'created.txt\',\'{db}\')"', drop: '' } });
  writeFileSync(join(r.dir, '.gitignore'), '.sdd/\n.env\ncreated.txt\n'); r.g('commit', '-qam', 'ign');
  const v = r.wt(['new', 'pagos', '--paths', 'src/features/wallet/**', ...CITA]);
  assert.equal(v.status, 0, v.stderr + v.stdout);
  const e = r.reg().pagos;
  assert.equal(e.db, 'playnex_s1_test');
  assert.equal(e.dbReady, true);
  assert.match(readFileSync(join(e.path, '.env'), 'utf8'), /DATABASE_URL_TEST=postgres:\/\/u:p@127\.0\.0\.1:5433\/playnex_s1_test\?sslmode=disable/);
  assert.match(readFileSync(join(r.dir, '.env'), 'utf8'), /\/playnex_test\?/, 'el .env del repo principal no se toca');
  assert.equal(readFileSync(join(e.path, 'created.txt'), 'utf8'), 'playnex_s1_test');
  r.done();
});

test('verify-receipt: acepta el worktree del kit y corre los gates con el PORT del slot', () => {
  const r = mkRepo();
  assert.equal(r.wt(['new', 'pagos', '--paths', 'src/features/wallet/**', ...CITA]).status, 0);
  const p = r.reg().pagos.path;
  writeFileSync(join(p, 'src', 'features', 'wallet', 'w.ts'), 'w2\n');
  execFileSync('git', ['add', '-A'], { cwd: p });
  const v = spawnSync('node', [join(p, 'scripts', 'sdd', 'verify-receipt.mjs')], { cwd: p, encoding: 'utf8', env: { ...process.env, PORT: '' } });
  assert.equal(v.status, 0, v.stderr + v.stdout);
  assert.match(v.stdout, /worktree del kit: "pagos" slot 1/);
  r.done();
});

test('verify-receipt: un worktree creado a mano (sin slot) se sigue rechazando', () => {
  const r = mkRepo();
  const wtPath = join(r.base, 'amano');
  r.g('worktree', 'add', '-q', wtPath, '-b', 'amano');
  const v = spawnSync('node', [join(wtPath, 'scripts', 'sdd', 'verify-receipt.mjs')], { cwd: wtPath, encoding: 'utf8' });
  assert.equal(v.status, 2);
  assert.match(v.stderr, /worktree enlazado que el kit no abrió/);
  r.done();
});

test('done: se niega si no está mergeada; tras el merge borra carpeta + rama y libera el slot', () => {
  const r = mkRepo();
  assert.equal(r.wt(['new', 'pagos', '--paths', 'src/features/wallet/**', ...CITA]).status, 0);
  const p = r.reg().pagos.path;
  writeFileSync(join(p, 'src', 'features', 'wallet', 'w.ts'), 'w2\n');
  execFileSync('git', ['commit', '-qam', 'pagos'], { cwd: p });
  const no = r.wt(['done', 'pagos']);
  assert.equal(no.status, 2);
  assert.match(no.stderr, /no está mergeada/);
  r.g('merge', '-q', '--no-ff', '-m', 'merge pagos', 'feat/pagos');
  const ok = r.wt(['done', 'pagos']);
  assert.equal(ok.status, 0, ok.stderr);
  assert.ok(!existsSync(p));
  assert.equal(r.g('branch', '--list', 'feat/pagos'), '');
  assert.deepEqual(r.reg(), {});
  r.done();
});

test('done: con cambios sin commitear se niega; --descartar exige la cita y borra todo', () => {
  const r = mkRepo();
  assert.equal(r.wt(['new', 'pagos', '--paths', 'src/features/wallet/**', ...CITA]).status, 0);
  const p = r.reg().pagos.path;
  writeFileSync(join(p, 'src', 'features', 'wallet', 'w.ts'), 'sucio\n');
  assert.equal(r.wt(['done', 'pagos']).status, 2);
  assert.equal(r.wt(['done', 'pagos', '--descartar']).status, 2);
  const v = r.wt(['done', 'pagos', '--descartar', '--dev-dijo', 'tirala, no sirvió']);
  assert.equal(v.status, 0, v.stderr);
  assert.ok(!existsSync(p));
  assert.equal(r.g('branch', '--list', 'feat/pagos'), '');
  assert.match(readFileSync(join(r.dir, 'odd', 'tasks', '_bypass.log'), 'utf8'), /DESCARTADO feature=pagos/);
  r.done();
});

test('status + gc: carpeta borrada libera el slot, rama mergeada se borra, rama sin mergear se reporta y queda', () => {
  const r = mkRepo();
  assert.equal(r.wt(['new', 'pagos', '--paths', 'src/features/wallet/**', ...CITA]).status, 0);
  rmSync(r.reg().pagos.path, { recursive: true, force: true }); // p. ej. la limpieza de Cursor
  r.g('branch', 'feat/vieja-mergeada');
  r.g('checkout', '-q', '-b', 'feat/abandonada'); writeFileSync(join(r.dir, 'x.txt'), 'x\n'); r.g('add', '-A'); r.g('commit', '-qm', 'x'); r.g('checkout', '-q', 'main');
  const s = r.wt(['status', '--check']);
  assert.equal(s.status, 1);
  assert.match(s.stdout, /CARPETA BORRADA/);
  assert.match(s.stdout, /SIN mergear.*feat\/abandonada/);
  const gc = r.wt(['gc']);
  assert.equal(gc.status, 0, gc.stderr);
  assert.deepEqual(r.reg(), {});
  assert.equal(r.g('branch', '--list', 'feat/vieja-mergeada'), '');
  assert.equal(r.g('branch', '--list', 'feat/pagos'), '', 'feat/pagos no tenía commits propios: estaba mergeada');
  assert.match(r.g('branch', '--list', 'feat/abandonada'), /feat\/abandonada/, 'gc nunca borra trabajo sin mergear');
  r.done();
});

test('setup desde Cursor: registra el worktree con slot libre; sin slot falla y verify lo rechaza', () => {
  const r = mkRepo({ max: 1 });
  const a = join(r.base, 'cursor-a');
  r.g('worktree', 'add', '-q', a, '-b', 'feat/ui-a');
  const v = r.wt(['setup'], a);
  assert.equal(v.status, 0, v.stderr);
  assert.equal(r.reg()['ui-a'].origin, 'cursor-ui');
  const b = join(r.base, 'cursor-b');
  r.g('worktree', 'add', '-q', b, '-b', 'feat/ui-b');
  const w = r.wt(['setup'], b);
  assert.equal(w.status, 1);
  assert.match(w.stderr, /Tope de 1/);
  r.done();
});

test('concurrencia: 3 wt new a la vez → slots, puertos y BD distintos; ninguno queda sin registrar', async () => {
  const r = mkRepo({ max: 3, db: { env: ['DATABASE_URL_TEST'], name: 'playnex_s{slot}_test', create: 'node -e "setTimeout(()=>{},300)"' } });
  const { spawn } = await import('node:child_process');
  const run = (name, path) => new Promise((ok) => {
    const c = spawn('node', [join(r.dir, 'scripts', 'sdd', 'wt.mjs'), 'new', name, '--paths', path, ...CITA], { cwd: r.dir });
    c.on('close', ok);
  });
  const codes = await Promise.all([
    run('uno', 'src/features/wallet/**'), run('dos', 'src/features/catalogo/**'), run('tres', 'src/features/chat/**'),
  ]);
  assert.deepEqual(codes, [0, 0, 0]);
  const e = Object.values(r.reg());
  assert.equal(e.length, 3);
  assert.deepEqual(e.map((x) => x.slot).sort(), [1, 2, 3]);
  assert.equal(new Set(e.map((x) => x.db)).size, 3);
  assert.equal(r.g('worktree', 'list').split('\n').length, 4);
  assert.ok(!existsSync(join(r.dir, '.git', 'sdd-worktrees.lock')), 'el candado se suelta');
  r.done();
});

test('setup dos veces no repite crear la BD (idempotente)', () => {
  const r = mkRepo({ db: { env: ['DATABASE_URL_TEST'], name: 'playnex_s{slot}_test', create: 'node -e "const f=require(\'fs\');if(f.existsSync(\'db-{db}\'))process.exit(1);f.writeFileSync(\'db-{db}\',\'\')"' } });
  writeFileSync(join(r.dir, '.gitignore'), '.sdd/\n.env\ndb-*\n'); r.g('commit', '-qam', 'ign');
  assert.equal(r.wt(['new', 'pagos', '--paths', 'src/features/wallet/**', ...CITA]).status, 0);
  const v = r.wt(['setup'], r.reg().pagos.path);
  assert.equal(v.status, 0, v.stderr + v.stdout);
  assert.equal(r.reg().pagos.dbReady, true);
  r.done();
});

test('done borra la rama aunque el repo principal esté parado en otra rama sin el merge', () => {
  const r = mkRepo();
  assert.equal(r.wt(['new', 'pagos', '--paths', 'src/features/wallet/**', ...CITA]).status, 0);
  const p = r.reg().pagos.path;
  writeFileSync(join(p, 'src', 'features', 'wallet', 'w.ts'), 'w2\n');
  execFileSync('git', ['commit', '-qam', 'pagos'], { cwd: p });
  r.g('branch', 'vieja');
  r.g('merge', '-q', '--no-ff', '-m', 'merge pagos', 'feat/pagos');
  r.g('checkout', '-q', 'vieja');
  const v = r.wt(['done', 'pagos']);
  assert.equal(v.status, 0, v.stderr);
  assert.equal(r.g('branch', '--list', 'feat/pagos'), '');
  r.done();
});

test('worktree de Cursor sin paths bloquea wt new hasta que se declaran con wt paths', () => {
  const r = mkRepo();
  const a = join(r.base, 'cursor-a');
  r.g('worktree', 'add', '-q', a, '-b', 'feat/ui-a');
  assert.equal(r.wt(['setup'], a).status, 0);
  const bloq = r.wt(['new', 'pagos', '--paths', 'src/features/wallet/**', ...CITA]);
  assert.equal(bloq.status, 3);
  assert.match(bloq.stderr, /no declaró paths/);
  assert.equal(r.wt(['paths', 'ui-a', '--paths', 'src/features/catalogo/**']).status, 0);
  assert.equal(r.wt(['new', 'pagos', '--paths', 'src/features/wallet/**', ...CITA]).status, 0);
  r.done();
});
