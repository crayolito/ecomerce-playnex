// node --test .cursor/scripts/sdd/*.test.mjsreceipt.test.mjs
// Crea un repo git temporal y ejercita verify-receipt / check-receipt en cada estado.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync, rmSync, existsSync, cpSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

function mkRepo(gates) {
  const dir = mkdtempSync(join(tmpdir(), 'sdd-receipt-'));
  const g = (...a) => execFileSync('git', a, { cwd: dir, encoding: 'utf8' }).trim();
  g('init', '-q');
  g('config', 'user.email', 't@t');
  g('config', 'user.name', 't');
  cpSync(here, join(dir, 'scripts', 'sdd'), { recursive: true });
  writeFileSync(join(dir, '.gitignore'), '.sdd/\n');
  mkdirSync(join(dir, '.cursor'), { recursive: true });
  writeFileSync(join(dir, '.cursor', 'sdd.receipt.json'), JSON.stringify({ gates, budget: { maxLines: 400 } }));
  writeFileSync(join(dir, 'a.txt'), 'uno\n');
  g('add', '-A');
  g('commit', '-q', '-m', 'init');
  const run = (script, env = {}) =>
    spawnSync('node', [join(dir, 'scripts', 'sdd', script)], { cwd: dir, encoding: 'utf8', env: { ...process.env, ...env } });
  return { dir, g, run, done: () => rmSync(dir, { recursive: true, force: true }) };
}

const OK = { ok: 'node -e "process.exit(0)"' };
const RED = { ok: 'node -e "process.exit(0)"', red: 'node -e "process.exit(3)"' };

test('gate rojo → no hay recibo y verify sale 1', () => {
  const r = mkRepo(RED);
  writeFileSync(join(r.dir, 'a.txt'), 'dos dos\n'); r.g('add', '-A');
  const v = r.run('verify-receipt.mjs');
  assert.equal(v.status, 1);
  assert.ok(!existsSync(join(r.dir, '.sdd', 'receipt.json')));
  r.done();
});

test('worktree sucio → verify se niega (exit 2)', () => {
  const r = mkRepo(OK);
  writeFileSync(join(r.dir, 'a.txt'), 'dos dos\n'); // sin stagear
  assert.equal(r.run('verify-receipt.mjs').status, 2);
  r.done();
});

test('sin recibo → pre-commit bloquea', () => {
  const r = mkRepo(OK);
  writeFileSync(join(r.dir, 'a.txt'), 'dos dos\n'); r.g('add', '-A');
  assert.equal(r.run('check-receipt.mjs').status, 1);
  r.done();
});

test('recibo válido → pre-commit pasa', () => {
  const r = mkRepo(OK);
  writeFileSync(join(r.dir, 'a.txt'), 'dos dos\n'); r.g('add', '-A');
  assert.equal(r.run('verify-receipt.mjs').status, 0);
  const c = r.run('check-receipt.mjs');
  assert.equal(c.status, 0, c.stderr);
  r.done();
});

test('cambio después de verificar → pre-commit bloquea', () => {
  const r = mkRepo(OK);
  writeFileSync(join(r.dir, 'a.txt'), 'dos dos\n'); r.g('add', '-A');
  assert.equal(r.run('verify-receipt.mjs').status, 0);
  writeFileSync(join(r.dir, 'a.txt'), 'tres tres tres\n'); r.g('add', '-A');
  const c = r.run('check-receipt.mjs');
  assert.equal(c.status, 1);
  assert.match(c.stderr, /cambió después de verificar/);
  r.done();
});

test('recibo de otro HEAD → bloquea', () => {
  const r = mkRepo(OK);
  writeFileSync(join(r.dir, 'a.txt'), 'dos dos\n'); r.g('add', '-A');
  assert.equal(r.run('verify-receipt.mjs').status, 0);
  r.g('commit', '-q', '-m', 'uno');            // commit sin hook (no está instalado en el temp)
  writeFileSync(join(r.dir, 'a.txt'), 'dos dos\n'); r.g('add', '-A'); // mismo árbol, distinto HEAD
  assert.match(r.run('check-receipt.mjs').stderr, /otro HEAD/);
  r.done();
});

test('>400 líneas → por defecto avisa y pasa (guía ODD); con budget.mode "block" bloquea salvo SDD_SIZE_EXCEPTION', () => {
  const r = mkRepo(OK);
  writeFileSync(join(r.dir, 'big.txt'), Array.from({ length: 450 }, (_, i) => `l${i}`).join('\n') + '\n');
  r.g('add', '-A');
  assert.equal(r.run('verify-receipt.mjs').status, 0);
  const w = r.run('check-receipt.mjs');
  assert.equal(w.status, 0, w.stderr);
  assert.match(w.stderr, /guía de 400/);
  writeFileSync(join(r.dir, '.cursor', 'sdd.receipt.json'), JSON.stringify({ gates: OK, budget: { maxLines: 400, mode: 'block' } }));
  assert.equal(r.run('check-receipt.mjs').status, 1);
  assert.equal(r.run('check-receipt.mjs', { SDD_SIZE_EXCEPTION: '1' }).status, 0);
  r.done();
});

test('gatesSensibles corren solo si lo stageado toca zona sensible', () => {
  const r = mkRepo(OK);
  mkdirSync(join(r.dir, '.cursor', 'scripts', 'sdd'), { recursive: true });
  cpSync(join(here, 'sdd-gate.mjs'), join(r.dir, '.cursor', 'scripts', 'sdd', 'sdd-gate.mjs'));
  cpSync(join(here, 'read-proof.mjs'), join(r.dir, '.cursor', 'scripts', 'sdd', 'read-proof.mjs'));
  writeFileSync(join(r.dir, '.cursor', 'sdd.paths.json'), JSON.stringify({ specRequired: { paths: ['src/wallet/**'], diffPatterns: [] }, featuresDir: 'odd/tasks', bypassLog: 'odd/tasks/_bypass.log', ignore: ['odd/**'] }));
  writeFileSync(join(r.dir, '.cursor', 'sdd.receipt.json'), JSON.stringify({ gates: OK, gatesSensibles: { lento: 'node -e "process.exit(4)"' }, budget: { maxLines: 400 } }));
  writeFileSync(join(r.dir, 'a.txt'), 'comun\n'); r.g('add', '-A');
  assert.equal(r.run('verify-receipt.mjs').status, 0); // no toca zona sensible: el gate lento no corre
  mkdirSync(join(r.dir, 'src', 'wallet'), { recursive: true });
  writeFileSync(join(r.dir, 'src', 'wallet', 'w.ts'), 'x\n'); r.g('add', '-A');
  assert.equal(r.run('verify-receipt.mjs').status, 1); // toca zona sensible: corre el lento y da rojo
  r.done();
});

test('los hooks se versionan ejecutables: un clon no necesita chmod manual', (t) => {
  // `setup.sh` hace chmod en disco, pero el bit no se versiona: si el índice
  // dice 100644, todo clon/CI/worktree arranca con el gate completo apagado.
  const root = execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd: here, encoding: 'utf8' }).trim();
  const out = execFileSync('git', ['ls-files', '-s', '.cursor/githooks'], { cwd: root, encoding: 'utf8' });
  const modes = out.split('\n').filter(Boolean).map((line) => line.split(' ')[0]);
  if (modes.length === 0) return t.skip('este repo no versiona .cursor/githooks');
  for (const mode of modes)
    assert.equal(mode, '100755', `hook versionado en modo ${mode}: git update-index --chmod=+x .cursor/githooks/*`);
});

test('el hook real bloquea git commit y deja pasar con recibo', () => {
  const r = mkRepo(OK);
  cpSync(join(here, '..', '..', 'githooks'), join(r.dir, '.cursor', 'githooks'), { recursive: true });
  for (const h of ['pre-commit', 'pre-merge-commit', 'pre-push', 'post-commit', 'post-checkout', 'post-merge'])
    { try { chmodSync(join(r.dir, '.cursor', 'githooks', h), 0o755); } catch {} }
  cpSync(here, join(r.dir, '.cursor', 'scripts', 'sdd'), { recursive: true });
  r.g('add', '-A'); r.g('commit', '-q', '-m', 'kit', '--no-verify'); // el kit no cuenta en el presupuesto del test
  r.g('config', 'core.hooksPath', '.cursor/githooks');
  writeFileSync(join(r.dir, 'a.txt'), 'dos dos\n'); r.g('add', '-A');
  const blocked = spawnSync('git', ['commit', '-q', '-m', 'x'], { cwd: r.dir, encoding: 'utf8' });
  assert.notEqual(blocked.status, 0);
  assert.equal(r.run('verify-receipt.mjs').status, 0);
  const ok = spawnSync('git', ['commit', '-q', '-m', 'x'], { cwd: r.dir, encoding: 'utf8' });
  assert.equal(ok.status, 0, ok.stderr);
  r.done();
});

test('recibo forjado a mano (gates vacíos, tree correcto) → bloquea', () => {
  const r = mkRepo(OK);
  writeFileSync(join(r.dir, 'a.txt'), 'dos dos\n'); r.g('add', '-A');
  const tree = r.g('write-tree'); const head = r.g('rev-parse', 'HEAD');
  mkdirSync(join(r.dir, '.sdd'), { recursive: true });
  writeFileSync(join(r.dir, '.sdd', 'receipt.json'), JSON.stringify({ version: 1, tree, head, gates: {} }));
  const c = r.run('check-receipt.mjs');
  assert.equal(c.status, 1);
  assert.match(c.stderr, /no incluye el gate configurado/);
  r.done();
});

test('guardia de esquemas: gate verde que modifica db/schema.sql → rojo sin recibo', () => {
  const r = mkRepo({
    ok: 'node -e "require(\'fs\').appendFileSync(\'db/schema.sql\',\'x\')"',
  });
  mkdirSync(join(r.dir, 'db'), { recursive: true });
  writeFileSync(join(r.dir, 'db', 'schema.sql'), '-- schema\n');
  r.g('add', '-A');
  r.g('commit', '-q', '-m', 'schema');
  const v = r.run('verify-receipt.mjs');
  assert.notEqual(v.status, 0);
  assert.ok(!existsSync(join(r.dir, '.sdd', 'receipt.json')));
  assert.match(`${v.stdout}\n${v.stderr}`, /Guardia de esquemas/);
  assert.match(`${v.stdout}\n${v.stderr}`, /db\/schema\.sql/);
  r.done();
});

test('guardia de esquemas: gate verde que borra .cursor/.../schema.sql → rojo sin recibo', () => {
  const rel = '.cursor/skills/database/schema/schema.sql';
  const r = mkRepo({
    ok: `node -e "require('fs').rmSync('${rel}')"`,
  });
  mkdirSync(join(r.dir, '.cursor', 'skills', 'database', 'schema'), { recursive: true });
  writeFileSync(join(r.dir, rel), '-- schema\n');
  r.g('add', '-A');
  r.g('commit', '-q', '-m', 'schema');
  const v = r.run('verify-receipt.mjs');
  assert.notEqual(v.status, 0);
  assert.ok(!existsSync(join(r.dir, '.sdd', 'receipt.json')));
  assert.match(`${v.stdout}\n${v.stderr}`, /Guardia de esquemas/);
  assert.match(`${v.stdout}\n${v.stderr}`, /schema\.sql/);
  r.done();
});

test('guardia de esquemas: gate que reescribe mismo contenido → verde y emite recibo', () => {
  const r = mkRepo({
    ok: 'node -e "require(\'fs\').writeFileSync(\'db/schema.sql\', require(\'fs\').readFileSync(\'db/schema.sql\'))"',
  });
  mkdirSync(join(r.dir, 'db'), { recursive: true });
  writeFileSync(join(r.dir, 'db', 'schema.sql'), '-- schema\n');
  r.g('add', '-A');
  r.g('commit', '-q', '-m', 'schema');
  const v = r.run('verify-receipt.mjs');
  assert.equal(v.status, 0, v.stderr);
  assert.ok(existsSync(join(r.dir, '.sdd', 'receipt.json')));
  r.done();
});

test('contract-pin: set pinea, check pasa, cambio del contrato → rojo, re-pin → verde', () => {
  const r = mkRepo(OK);
  writeFileSync(join(r.dir, 'openapi.yaml'), 'v1\n');
  const pin = (m, a = []) => spawnSync('node', [join(r.dir, 'scripts', 'sdd', 'contract-pin.mjs'), m, ...a], { cwd: r.dir, encoding: 'utf8' });
  assert.equal(pin('set', ['openapi.yaml', 'api']).status, 0);
  assert.equal(pin('check').status, 0);
  writeFileSync(join(r.dir, 'openapi.yaml'), 'v2 breaking\n');
  const c = pin('check');
  assert.equal(c.status, 1);
  assert.match(c.stderr, /cambió en el backend/);
  assert.equal(pin('set', ['openapi.yaml', 'api']).status, 0);
  assert.equal(pin('check').status, 0);
  r.done();
});

test('worktree enlazado → verify se niega (exit 2) salvo cita del dev en SDD_ALLOW_WORKTREE', () => {
  const r = mkRepo(OK);
  const wt = r.dir + '-wt';
  r.g('worktree', 'add', '-q', wt, '-b', 'tarea');
  const run = (env = {}) => spawnSync('node', [join(wt, 'scripts', 'sdd', 'verify-receipt.mjs')], { cwd: wt, encoding: 'utf8', env: { ...process.env, ...env } });
  const v = run();
  assert.equal(v.status, 2);
  assert.match(v.stderr, /worktree enlazado/);
  assert.equal(run({ SDD_ALLOW_WORKTREE: '1' }).status, 2);
  const ok = run({ SDD_ALLOW_WORKTREE: 'dev dijo: "probá el worktree"' });
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(ok.stderr, /worktree autorizado/);
  r.g('worktree', 'remove', '--force', wt);
  r.done();
});

test('merge sin conflictos con choque semántico: pre-merge-commit exige recibo del resultado', () => {
  // A cambia la firma de precio(); B (en paralelo) la sigue llamando con la vieja. git mergea limpio.
  // El gate "typecheck" simula tsc: falla si alguien llama precio() con un número suelto.
  const r = mkRepo({ typecheck: 'node -e "const fs=require(\'fs\');const s=fs.readFileSync(\'b.js\',\'utf8\');const a=fs.readFileSync(\'a.js\',\'utf8\');process.exit(/precio\\(\\{/.test(a)&&/precio\\(\\d/.test(s)?3:0)"' });
  cpSync(join(here, '..', '..', 'githooks'), join(r.dir, '.cursor', 'githooks'), { recursive: true });
  cpSync(here, join(r.dir, '.cursor', 'scripts', 'sdd'), { recursive: true });
  for (const h of ['pre-commit', 'pre-merge-commit']) chmodSync(join(r.dir, '.cursor', 'githooks', h), 0o755);
  writeFileSync(join(r.dir, 'a.js'), 'function precio(c){return c}\n');
  writeFileSync(join(r.dir, 'b.js'), '// sin uso\n');
  r.g('add', '-A'); r.g('commit', '-q', '-m', 'kit', '--no-verify');
  r.g('branch', '-M', 'main');
  r.g('config', 'core.hooksPath', '.cursor/githooks');
  r.g('checkout', '-q', '-b', 'feat/a');
  writeFileSync(join(r.dir, 'a.js'), 'function precio({c}){return c}\n'); r.g('add', '-A');
  assert.equal(r.run('verify-receipt.mjs').status, 0); r.g('commit', '-q', '-m', 'a');
  r.g('checkout', '-q', 'main'); r.g('checkout', '-q', '-b', 'feat/b');
  writeFileSync(join(r.dir, 'b.js'), 'precio(100)\n'); r.g('add', '-A');
  assert.equal(r.run('verify-receipt.mjs').status, 0); r.g('commit', '-q', '-m', 'b');
  r.g('checkout', '-q', 'main');
  assert.equal(spawnSync('git', ['merge', '-q', '--no-ff', '-m', 'a', 'feat/a'], { cwd: r.dir }).status, 1, 'merge sin recibo: bloqueado');
  r.g('merge', '--abort');
  r.g('merge', '-q', '--no-ff', '--no-commit', 'feat/a');
  assert.equal(r.run('verify-receipt.mjs').status, 0);
  assert.equal(spawnSync('git', ['commit', '-q', '-m', 'merge a'], { cwd: r.dir }).status, 0);
  r.g('merge', '-q', '--no-ff', '--no-commit', 'feat/b');
  assert.equal(r.run('verify-receipt.mjs').status, 1, 'el choque semántico se ve en el resultado del merge');
  assert.notEqual(spawnSync('git', ['commit', '-q', '-m', 'merge b'], { cwd: r.dir }).status, 0, 'y no entra a main');
  r.done();
});
