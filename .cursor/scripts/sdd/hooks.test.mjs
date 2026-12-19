// Ronda 10 — escenarios de los hooks de Cursor (sessionStart, subagentStart), del gate sdd-self-test
// y de la salida del recibo. Engram y CodeGraph se simulan con binarios falsos escritos en Node
// (envoltorio .cmd en Windows, sh en el resto): se prueba el contrato del hook, no Engram.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decidir, leerModo } from '../../hooks/subagent-start.mjs';
import { resolveCommand } from '../../hooks/session-start.mjs';

const KIT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const SESSION = join(KIT, 'hooks', 'session-start.mjs');
const SUBAGENT = join(KIT, 'hooks', 'subagent-start.mjs');
const SELFTEST = join(KIT, 'scripts', 'sdd', 'kit-self-test.mjs');
const isWin = process.platform === 'win32';
// maxRetries: en Windows un proceso recién terminado puede retener la carpeta unos instantes (EPERM).
const rm = (d) => rmSync(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });

function git(cwd, ...args) {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8' });
  assert.equal(r.status, 0, `git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout.trim();
}
function gitUser(dir) { git(dir, 'config', 'user.email', 't@t'); git(dir, 'config', 'user.name', 't'); }

// Binario falso multiplataforma: la lógica va en un .mjs; el ejecutable es un envoltorio.
function fakeBin(binDir, name, jsBody) {
  const js = join(binDir, `${name}.fake.mjs`);
  writeFileSync(js, jsBody);
  if (isWin) {
    const p = join(binDir, `${name}.cmd`);
    writeFileSync(p, `@echo off\r\n"${process.execPath}" "${js}" %*\r\n`);
    return p;
  }
  const p = join(binDir, name);
  writeFileSync(p, `#!/bin/sh\nexec "${process.execPath}" "${js}" "$@"\n`);
  chmodSync(p, 0o755);
  return p;
}

const ENGRAM = {
  ok: `const a=process.argv.slice(2);console.log('## Memoria reciente ('+a[a.indexOf('--project')+1]+')');console.log('- decisión: pagos con idempotency key');`,
  falla: `console.error('database is locked');process.exit(1);`,
  colgado: `setTimeout(()=>{},5000);`,
  enorme: `for(let i=0;i<3000;i++)console.log('linea de memoria '+i);`,
  sinproyecto: `console.error('error: unknown project "playnexstore"');process.exit(1);`,
};

function repo({ engram = 'ok', codegraphBin = true, index = 'db', mcp = true, engramConfig = 'playnexstore' } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'hook-'));
  git(dir, 'init', '-q');
  mkdirSync(join(dir, '.cursor'), { recursive: true });
  const bin = join(dir, 'bin');
  mkdirSync(bin);
  const engramBin = engram === 'ausente' ? join(bin, 'no-existe') : fakeBin(bin, 'engram', ENGRAM[engram]);
  const cgBin = codegraphBin ? fakeBin(bin, 'codegraph', 'process.exit(0)') : join(bin, 'no-cg');
  if (index !== 'ninguno') {
    mkdirSync(join(dir, '.codegraph'));
    writeFileSync(join(dir, '.codegraph', '.gitignore'), '*\n');
    if (index === 'db') writeFileSync(join(dir, '.codegraph', 'codegraph.db'), '');
  }
  if (engramConfig) {
    mkdirSync(join(dir, '.engram'));
    writeFileSync(join(dir, '.engram', 'config.json'), JSON.stringify({ project_name: engramConfig }));
  }
  if (mcp) {
    writeFileSync(join(dir, '.cursor', 'mcp.json'), JSON.stringify({
      mcpServers: {
        codegraph: { command: cgBin, args: ['serve', '--mcp'] },
        engram: { command: engramBin, args: ['mcp', '--tools=agent', '--project', 'playnexstore'] },
      },
    }));
  }
  return dir;
}

function runSession(cwd, env = {}, input = '{"session_id":"s1"}') {
  const r = spawnSync(process.execPath, [SESSION], {
    cwd, input, encoding: 'utf8',
    // 30 s por defecto: con la máquina cargada el binario falso puede tardar más de los 8 s reales.
    env: { ...process.env, CURSOR_PROJECT_DIR: '', WORKSPACE_FOLDER_PATHS: '', SDD_HOOK_TIMEOUT_MS: '30000', SDD_GENTLE_AI_BIN: '', ...env },
  });
  assert.equal(r.status, 0, 'el hook de arranque nunca sale con error');
  const out = JSON.parse(r.stdout);
  assert.equal(typeof out.additional_context, 'string');
  return out.additional_context;
}

test('arranque: Engram y CodeGraph sanos → memoria inyectada, sin avisos', () => {
  const dir = repo();
  try {
    const ctx = runSession(dir);
    assert.match(ctx, /Engram OK \(proyecto playnexstore\)/);
    assert.match(ctx, /CodeGraph OK/);
    assert.match(ctx, /ENGRAM — contexto inicial/);
    assert.match(ctx, /Memoria reciente \(playnexstore\)/, 'pasa --project de mcp.json');
    assert.doesNotMatch(ctx, /⚠️ STACK/);
  } finally { rm(dir); }
});

test('arranque: proyecto sin memorias todavía → normal, sin orden de parar', () => {
  const dir = repo({ engram: 'sinproyecto' });
  try {
    const ctx = runSession(dir);
    assert.match(ctx, /sin memorias todavía/);
    assert.doesNotMatch(ctx, /⚠️ STACK/);
  } finally { rm(dir); }
});

test('arranque: --project de mcp.json ≠ .engram/config.json → aviso y NO inyecta memoria ajena', () => {
  const dir = repo({ engramConfig: 'otro-proyecto' });
  try {
    const ctx = runSession(dir);
    assert.match(ctx, /⚠️ STACK/);
    assert.match(ctx, /otro-proyecto/);
    assert.doesNotMatch(ctx, /ENGRAM — contexto inicial/);
  } finally { rm(dir); }
});

test('arranque: binario de Engram ausente → aviso con la regla de reparar o preguntar', () => {
  const dir = repo({ engram: 'ausente' });
  try {
    const ctx = runSession(dir);
    assert.match(ctx, /⚠️ STACK/);
    assert.match(ctx, /Engram: no encuentro/);
    assert.match(ctx, /PARÁ y preguntale al dev/);
    assert.doesNotMatch(ctx, /ENGRAM — contexto inicial/);
  } finally { rm(dir); }
});

test('arranque: Engram responde con error → aviso con el motivo real', () => {
  const dir = repo({ engram: 'falla' });
  try {
    const ctx = runSession(dir);
    assert.match(ctx, /salió con código 1/);
    assert.match(ctx, /database is locked/);
  } finally { rm(dir); }
});

test('arranque: Engram colgado → no traba el chat, avisa por timeout', () => {
  const dir = repo({ engram: 'colgado' });
  try {
    const t0 = Date.now();
    const ctx = runSession(dir, { SDD_HOOK_TIMEOUT_MS: '1500' });
    assert.ok(Date.now() - t0 < 4500, 'respeta el timeout');
    assert.match(ctx, /no respondió/);
  } finally { rm(dir); }
});

test('arranque: memoria enorme → se recorta (techo de tokens) y lo dice', () => {
  const dir = repo({ engram: 'enorme' });
  try {
    const ctx = runSession(dir, { SDD_HOOK_MAX_CHARS: '2000' });
    assert.match(ctx, /recortado por el hook/);
    assert.ok(ctx.length < 2600, `contexto acotado (${ctx.length} chars)`);
  } finally { rm(dir); }
});

test('arranque: .codegraph/ solo con .gitignore (sin codegraph.db) → aviso, no "CodeGraph OK"', () => {
  const dir = repo({ index: 'carpeta' });
  try {
    const ctx = runSession(dir);
    assert.doesNotMatch(ctx, /CodeGraph OK/);
    assert.match(ctx, /no hay índice \(`\.codegraph\/codegraph\.db`\)/);
  } finally { rm(dir); }
});

test('arranque: worktree sin índice → normal, sin alarma', () => {
  const dir = repo({ index: 'carpeta' });
  try {
    gitUser(dir);
    writeFileSync(join(dir, 'a.txt'), 'x');
    git(dir, 'add', '-A'); git(dir, 'commit', '-qm', 'init');
    const wt = join(dir, 'wt-feature');
    git(dir, 'worktree', 'add', '-q', wt);
    const ctx = runSession(wt);
    assert.match(ctx, /worktree sin índice propio/);
    assert.doesNotMatch(ctx, /CodeGraph OK/);
  } finally { rm(dir); }
});

test('arranque: sin mcp.json o con stdin basura → igual devuelve JSON válido y avisa', () => {
  const dir = mkdtempSync(join(tmpdir(), 'hook-'));
  try {
    git(dir, 'init', '-q');
    mkdirSync(join(dir, '.cursor'));
    const ctx = runSession(dir, {}, 'esto no es json');
    assert.match(ctx, /No pude leer `\.cursor\/mcp\.json`/);
  } finally { rm(dir); }
});

test('arranque: `cmd /c codegraph.cmd` → se comprueba el script, no `cmd`', () => {
  assert.deepEqual(resolveCommand('cmd', ['/c', 'codegraph.cmd', 'serve']), { target: 'codegraph.cmd', rest: ['serve'] });
  assert.deepEqual(resolveCommand('C:\\Windows\\System32\\cmd.exe', ['/C', 'engram.cmd']).target, 'engram.cmd');
  assert.equal(resolveCommand('/usr/local/bin/engram', ['mcp']).target, '/usr/local/bin/engram');
});

test('arranque: mcp.json con `cmd /c <script inexistente>` → avisa que falta el script', () => {
  const dir = repo();
  try {
    const cfg = JSON.parse(readFileSync(join(dir, '.cursor', 'mcp.json'), 'utf8'));
    cfg.mcpServers.codegraph = { command: 'cmd', args: ['/c', join(dir, 'bin', 'no-existe.cmd'), 'serve'] };
    writeFileSync(join(dir, '.cursor', 'mcp.json'), JSON.stringify(cfg));
    const ctx = runSession(dir);
    assert.match(ctx, /CodeGraph: no encuentro `.*no-existe\.cmd`/);
  } finally { rm(dir); }
});

const CON = '## Skills to load before work\n.cursor/rules/constitution.mdc\n.cursor/rules/constitution-codigo.mdc\nImplementá T2';

test('subagentes (avisar, por defecto): sin la constitución → arranca y te avisa', () => {
  const r = decidir({ subagent_type: 'generalPurpose', task: 'Implementá T2 de odd/tasks/pagos.md' });
  assert.equal(r.permission, 'allow');
  assert.match(r.user_message, /Aviso del stack/);
  assert.match(r.user_message, /constitution\.mdc/);
});

test('subagentes (bloquear): sin la constitución → rechazado con el arreglo; con las dos → pasa', () => {
  const r = decidir({ subagent_type: 'generalPurpose', task: 'Implementá T2' }, 'bloquear');
  assert.equal(r.permission, 'deny');
  assert.match(r.user_message, /Skills to load before work/);
  assert.equal(decidir({ subagent_type: 'generalPurpose', task: CON }, 'bloquear').permission, 'allow');
});

test('subagentes: falta una de las dos rutas → la nombra', () => {
  const r = decidir({ subagent_type: 'jd-fix-agent', task: '.cursor/rules/constitution.mdc' }, 'bloquear');
  assert.equal(r.permission, 'deny');
  assert.match(r.user_message, /constitution-codigo\.mdc/);
});

test('subagentes: exploradores de solo lectura pasan sin aviso', () => {
  for (const t of ['explore', 'Explore', 'browser', 'cursor-guide', 'ci-watcher']) {
    const r = decidir({ subagent_type: t, task: 'mapeá el flujo de checkout' }, 'bloquear');
    assert.equal(r.permission, 'allow', t);
    assert.equal(r.user_message, undefined, t);
  }
});

test('subagentes: [solo-lectura] exime solo a generalPurpose y shell; nunca a los que escriben o juzgan', () => {
  assert.equal(decidir({ subagent_type: 'generalPurpose', task: '[solo-lectura] resumí la doc' }, 'bloquear').permission, 'allow');
  assert.equal(decidir({ subagent_type: 'shell', task: '[SOLO-LECTURA] corré git status' }, 'bloquear').permission, 'allow');
  for (const t of ['shell', 'jd-fix-agent', 'best-of-n-runner', 'jd-judge-a', 'jd-judge-b', 'auditor']) {
    const task = t === 'shell' ? 'corré el build y arreglá' : '[solo-lectura] trabajá';
    assert.equal(decidir({ subagent_type: t, task }, 'bloquear').permission, 'deny', t);
  }
});

test('subagentes: modo leído de subagent-start.json (por defecto avisar; bloquear solo si lo dice)', () => {
  const d = mkdtempSync(join(tmpdir(), 'modo-'));
  try {
    assert.equal(leerModo(d), 'avisar', 'sin archivo');
    writeFileSync(join(d, 'subagent-start.json'), '{"modo":"bloquear"}');
    assert.equal(leerModo(d), 'bloquear');
    writeFileSync(join(d, 'subagent-start.json'), 'roto');
    assert.equal(leerModo(d), 'avisar', 'archivo roto → avisar');
    assert.equal(leerModo(join(KIT, 'hooks')), 'avisar', 'el kit sale en avisar hasta la prueba en vivo');
  } finally { rm(d); }
});

test('subagentes: el proceso real responde JSON y falla abierto ante entrada ilegible', () => {
  const run = (input) => JSON.parse(spawnSync(process.execPath, [SUBAGENT], { input, encoding: 'utf8' }).stdout);
  const r = run('{"subagent_type":"generalPurpose","task":"escribí"}');
  assert.equal(r.permission, 'allow');
  assert.match(r.user_message, /Aviso del stack/);
  assert.equal(run('basura').permission, 'allow');
  assert.equal(run('').permission, 'allow');
});

test('hooks.json: JSON válido, apunta a los dos hooks que existen', () => {
  const cfg = JSON.parse(readFileSync(join(KIT, 'hooks.json'), 'utf8'));
  assert.equal(cfg.version, 1);
  for (const [ev, file] of [['sessionStart', 'session-start.mjs'], ['subagentStart', 'subagent-start.mjs']]) {
    assert.match(cfg.hooks[ev][0].command, new RegExp(file.replace('.', '\\.')));
    assert.ok(existsSync(join(KIT, 'hooks', file)), file);
  }
});

function selfTestRepo() {
  const dir = mkdtempSync(join(tmpdir(), 'kitst-'));
  git(dir, 'init', '-q'); gitUser(dir);
  mkdirSync(join(dir, '.cursor', 'scripts'), { recursive: true });
  writeFileSync(join(dir, '.cursor', 'scripts', 'x.mjs'), 'contenido del kit que no cambia\n'.repeat(20));
  writeFileSync(join(dir, 'app.ts'), '1');
  git(dir, 'add', '-A'); git(dir, 'commit', '-qm', 'init');
  return dir;
}
const selfTest = (cwd, env = {}) => spawnSync(process.execPath, [SELFTEST], {
  cwd, encoding: 'utf8', env: { ...process.env, SDD_KIT_TEST: '', SDD_KIT_TEST_CMD: 'node -e "console.log(\'CORRIERON\');process.exit(3)"', ...env },
});

test('sdd-self-test: unidad que no toca .cursor/ → tests del kit saltados, exit 0', () => {
  const dir = selfTestRepo();
  try {
    writeFileSync(join(dir, 'app.ts'), '2'); git(dir, 'add', 'app.ts');
    const r = selfTest(dir);
    assert.equal(r.status, 0);
    assert.match(r.stdout, /saltados/);
    assert.doesNotMatch(r.stdout, /CORRIERON/);
  } finally { rm(dir); }
});

test('sdd-self-test: unidad que toca .cursor/ → corren y su exit manda (rojo sigue rojo)', () => {
  const dir = selfTestRepo();
  try {
    writeFileSync(join(dir, '.cursor', 'scripts', 'x.mjs'), '2'); git(dir, 'add', '-A');
    const r = selfTest(dir);
    assert.equal(r.status, 3);
    assert.match(r.stdout, /CORRIERON/);
  } finally { rm(dir); }
});

test('sdd-self-test: mover un archivo de .cursor/ hacia afuera → corren (no se saltea por el rename)', () => {
  const dir = selfTestRepo();
  try {
    git(dir, 'mv', '.cursor/scripts/x.mjs', 'x-movido.mjs');
    const r = selfTest(dir);
    assert.equal(r.status, 3);
    assert.match(r.stdout, /CORRIERON/);
  } finally { rm(dir); }
});

test('sdd-self-test: sin HEAD o con SDD_KIT_TEST=always → corren siempre', () => {
  const dir = mkdtempSync(join(tmpdir(), 'kitst-'));
  const d2 = selfTestRepo();
  try {
    git(dir, 'init', '-q');
    assert.equal(selfTest(dir).status, 3, 'primer commit');
    assert.equal(selfTest(d2, { SDD_KIT_TEST: 'always' }).status, 3);
  } finally { rm(dir); rm(d2); }
});

test('recibo: gate verde = 1 línea; gate rojo = log completo en .sdd/logs + cola en pantalla', () => {
  const dir = mkdtempSync(join(tmpdir(), 'recibo-'));
  try {
    git(dir, 'init', '-q'); gitUser(dir);
    cpSync(KIT, join(dir, '.cursor'), { recursive: true });
    const ruidoso = `node -e "for(let i=0;i<40;i++)console.log('ok '+i)"`;
    // El nombre del test fallido sale al PRINCIPIO de 300 líneas: con una cola corta se perdería.
    const rojo = `node -e "console.log('not ok 1 - checkout cobra dos veces (tests/pagos.test.ts:42)');for(let i=0;i<300;i++)console.log('detalle '+i);process.exit(1)"`;
    writeFileSync(join(dir, '.cursor', 'sdd.receipt.json'), JSON.stringify({
      gates: { verde1: ruidoso, verde2: ruidoso, rojo }, gatesSensibles: {}, budget: { maxLines: 100000, mode: 'warn' },
    }));
    writeFileSync(join(dir, 'a.ts'), 'x');
    git(dir, 'add', '-A');
    const r = spawnSync(process.execPath, ['.cursor/scripts/sdd/verify-receipt.mjs'], { cwd: dir, encoding: 'utf8' });
    const out = r.stdout + r.stderr;
    assert.notEqual(r.status, 0);
    assert.match(out, /✅ verde1 exit=0/);
    assert.doesNotMatch(out, /ok 39/, 'la salida de un gate verde no se imprime');
    const log = join(dir, '.sdd', 'logs', 'rojo.log');
    assert.ok(existsSync(log), 'log completo del gate rojo');
    assert.match(readFileSync(log, 'utf8'), /checkout cobra dos veces \(tests\/pagos\.test\.ts:42\)/);
    assert.match(out, /salida completa: .*rojo\.log/);
    assert.match(out, /detalle 299/);
  } finally { rm(dir); }
});

// ---------- Ronda 10.2: freno de bucles (I), .cursorignore (J), aviso de compactación (K) ----------
import { clasificar, registrar, firma } from '../../hooks/loop-guard.mjs';
import { mensaje as msgCompact, featuresAbiertas } from '../../hooks/pre-compact.mjs';
import { aplicar as aplicarIgnore, PATRONES } from './cursorignore.mjs';

const LOOP = join(KIT, 'hooks', 'loop-guard.mjs');
const COMPACT = join(KIT, 'hooks', 'pre-compact.mjs');
const shellFail = (cmd, err, conv = 'c1', root) => ({
  hook_event_name: 'postToolUse', conversation_id: conv, workspace_roots: root ? [root] : [],
  tool_name: 'Shell', tool_input: { command: cmd },
  tool_output: JSON.stringify({ exitCode: 1, stdout: '', stderr: err }),
});
const shellOk = (cmd, conv = 'c1', root) => ({ ...shellFail(cmd, '', conv, root), tool_output: JSON.stringify({ exitCode: 0, stdout: 'ok' }) });
function runLoop(payload) {
  return JSON.parse(spawnSync(process.execPath, [LOOP], { input: JSON.stringify(payload), encoding: 'utf8', cwd: payload.workspace_roots?.[0] }).stdout);
}
function loopRepo() { const d = mkdtempSync(join(tmpdir(), 'loop-')); mkdirSync(join(d, '.cursor')); return d; }

test('bucle: mismo comando, mismo error 2 veces → aviso para parar; la 1.ª no dice nada', () => {
  const d = loopRepo();
  try {
    assert.deepEqual(runLoop(shellFail('npm run build', 'Error: cannot find module x (line 12)', 'c1', d)), {});
    const r = runLoop(shellFail('npm run build', 'Error: cannot find module x (line 13)', 'c1', d));
    assert.match(r.additional_context, /Freno de bucle/);
    assert.match(r.additional_context, /2 veces/);
    assert.match(runLoop(shellFail('npm run build', 'Error: cannot find module x (line 14)', 'c1', d)).additional_context, /3 veces/);
  } finally { rm(d); }
});

test('bucle: error distinto, éxito en el medio u otra conversación → reinicia la cuenta', () => {
  const d = loopRepo();
  try {
    runLoop(shellFail('npm test', 'FAIL a.test.ts', 'c1', d));
    assert.deepEqual(runLoop(shellFail('npm test', 'FAIL b.test.ts', 'c1', d)), {}, 'otro error = progreso');
    runLoop(shellOk('npm test', 'c1', d));
    assert.deepEqual(runLoop(shellFail('npm test', 'FAIL b.test.ts', 'c1', d)), {}, 'tras un éxito');
    assert.deepEqual(runLoop(shellFail('npm test', 'FAIL b.test.ts', 'c2', d)), {}, 'otra conversación');
  } finally { rm(d); }
});

test('bucle: postToolUseFailure cuenta; interrupción o permiso denegado por el dev no', () => {
  const f = { hook_event_name: 'postToolUseFailure', tool_name: 'MCP:codegraph_explore', tool_input: { q: 'x' }, error_message: 'timeout after 30000ms', failure_type: 'timeout' };
  const ev = clasificar(f);
  const e = {};
  assert.equal(registrar(e, ev), 1);
  assert.equal(registrar(e, clasificar({ ...f, error_message: 'timeout after 30001ms' })), 2, 'los números no cambian la firma');
  assert.equal(clasificar({ ...f, is_interrupt: true }), null);
  assert.equal(clasificar({ ...f, failure_type: 'permission_denied' }), null);
  assert.equal(clasificar({ hook_event_name: 'postToolUse', tool_name: 'Read', tool_input: {} }), null);
  assert.equal(firma('ok\nError: boom at 12:3'), 'Error: boom at #:#');
});

test('bucle: entrada basura → {} y sale 0 (nunca traba)', () => {
  const r = spawnSync(process.execPath, [LOOP], { input: 'basura', encoding: 'utf8' });
  assert.equal(r.status, 0);
  assert.deepEqual(JSON.parse(r.stdout), {});
});

test('compactación: te avisa a vos con el prompt para retomar el documento abierto', () => {
  const d = mkdtempSync(join(tmpdir(), 'cmp-'));
  try {
    mkdirSync(join(d, '.cursor')); mkdirSync(join(d, 'odd', 'tasks'), { recursive: true });
    writeFileSync(join(d, 'odd', 'tasks', 'pagos.md'), '# Pagos\nEstado: abierta\n');
    writeFileSync(join(d, 'odd', 'tasks', 'login.md'), '# Login\nEstado: cerrada\n');
    writeFileSync(join(d, 'odd', 'tasks', '_bypass.log'), '');
    writeFileSync(join(d, 'odd', 'tasks', 'README.md'), '# Cómo usar esta carpeta\n');
    assert.deepEqual(featuresAbiertas(d), ['odd/tasks/pagos.md']);
    const r = JSON.parse(spawnSync(process.execPath, [COMPACT], {
      input: JSON.stringify({ context_usage_percent: 87.4, workspace_roots: [d] }), encoding: 'utf8',
    }).stdout);
    assert.match(r.user_message, /contexto al 87%/);
    assert.match(r.user_message, /Retomá odd\/tasks\/pagos\.md/);
    assert.match(r.user_message, /Leé y respetá todo el stack \.cursor/);
    assert.equal(r.additional_context, undefined, 'no le agrega tokens al agente');
    assert.match(msgCompact({}, join(d, 'no-existe')), /odd\/tasks\/<feature>\.md/);
    const solo = mkdtempSync(join(tmpdir(), 'cmp2-'));
    try {
      mkdirSync(join(solo, 'odd', 'tasks'), { recursive: true });
      writeFileSync(join(solo, 'odd', 'tasks', 'README.md'), '# guía\n');
      assert.match(msgCompact({}, solo), /odd\/tasks\/<feature>\.md/, 'sin documentos: texto genérico, nunca README');
    } finally { rm(solo); }
  } finally { rm(d); }
});

test('.cursorignore: agrega lo que falta, no duplica, respeta tus líneas y no tapa carpetas de código', () => {
  const d = mkdtempSync(join(tmpdir(), 'ign-'));
  try {
    writeFileSync(join(d, '.cursorignore'), 'db/dump.sql\npackage-lock.json');
    const agregados = aplicarIgnore(d);
    assert.ok(!agregados.includes('package-lock.json'), 'ya estaba');
    const txt = readFileSync(join(d, '.cursorignore'), 'utf8');
    assert.match(txt, /^db\/dump\.sql$/m, 'tu línea sigue');
    assert.match(txt, /^pnpm-lock\.yaml$/m);
    assert.match(txt, /^\/build\/$/m, 'anclado a la raíz: src/features/build/ no se tapa');
    assert.equal(aplicarIgnore(d).length, 0, 'segunda vez no agrega nada');
    assert.equal(txt.split('\n').filter((l) => l === 'package-lock.json').length, 1);
    for (const p of PATRONES.filter((x) => x.endsWith('/'))) assert.ok(p.startsWith('/'), `${p} anclado`);
  } finally { rm(d); }
});

test('hooks.json: los cinco eventos apuntan a scripts que existen', () => {
  const cfg = JSON.parse(readFileSync(join(KIT, 'hooks.json'), 'utf8'));
  for (const ev of ['sessionStart', 'subagentStart', 'postToolUse', 'postToolUseFailure', 'preCompact']) {
    const file = cfg.hooks[ev][0].command.split(' ').pop();
    assert.ok(existsSync(join(KIT, '..', file)), `${ev} → ${file}`);
  }
  assert.equal(cfg.hooks.postToolUse[0].matcher, 'Shell');
});

test('bucle: tsc --pretty con dos errores distintos y el mismo resumen → NO es bucle; el mismo error → sí', () => {
  const tsc = (linea) => `\x1b[96ma.ts\x1b[0m:\x1b[93m1\x1b[0m:\x1b[93m7\x1b[0m - \x1b[91merror\x1b[0m ${linea}\n\n1 const x = 1\n\nFound 1 error in a.ts\x1b[90m:1\x1b[0m\n`;
  const a = firma(tsc("TS2322: Type 'string' is not assignable to type 'number'."));
  const b = firma(tsc("TS2304: Cannot find name 'foo'."));
  assert.notEqual(a, b, 'errores distintos');
  assert.equal(a, firma(tsc("TS2322: Type 'string' is not assignable to type 'number'.")), 'mismo error');
  assert.doesNotMatch(a, /Found/, 'sin línea de resumen');
  assert.doesNotMatch(a, /\x1b/, 'sin colores');
});

test('referencias de branch-pr: la skill issue-creation existe', () => {
  assert.ok(existsSync(join(KIT, 'skills', 'issue-creation', 'SKILL.md')));
});

// ---------- Ronda 10.4: registro de skills de Gentleman (.atl/skill-registry.md) ----------
import { utimesSync } from 'node:fs';
const GENTLE_OK = `const fs=require('fs'),p=require('path');const a=process.argv.slice(2);const cwd=a[a.indexOf('--cwd')+1];fs.mkdirSync(p.join(cwd,'.atl'),{recursive:true});fs.writeFileSync(p.join(cwd,'.atl','skill-registry.md'),'# Skill Registry\\n');console.log('regenerated');`;
function conSkill(dir) {
  mkdirSync(join(dir, '.cursor', 'skills', 'database'), { recursive: true });
  writeFileSync(join(dir, '.cursor', 'skills', 'database', 'SKILL.md'), '---\nname: database\n---\n');
}

test('registro: no existe y gentle-ai está → lo regenera con el comando oficial', () => {
  const dir = repo(); conSkill(dir);
  try {
    const bin = fakeBin(join(dir, 'bin'), 'gentle-ai', GENTLE_OK.replace(/^/, "const require=(await import('node:module')).createRequire(import.meta.url);"));
    const ctx = runSession(dir, { SDD_GENTLE_AI_BIN: bin });
    assert.match(ctx, /Registro de skills regenerado \(no existía\)/);
    assert.ok(existsSync(join(dir, '.atl', 'skill-registry.md')));
    assert.doesNotMatch(ctx, /⚠️ STACK/);
  } finally { rm(dir); }
});

test('registro: existe y está al día → no corre nada', () => {
  const dir = repo(); conSkill(dir);
  try {
    mkdirSync(join(dir, '.atl')); writeFileSync(join(dir, '.atl', 'skill-registry.md'), 'x');
    const ctx = runSession(dir, { SDD_GENTLE_AI_BIN: join(dir, 'bin', 'no-hay') });
    assert.match(ctx, /Registro de skills al día/);
  } finally { rm(dir); }
});

test('registro: una skill más nueva que el registro → lo regenera', () => {
  const dir = repo(); conSkill(dir);
  try {
    mkdirSync(join(dir, '.atl')); const f = join(dir, '.atl', 'skill-registry.md'); writeFileSync(f, 'viejo');
    const viejo = new Date(Date.now() - 3600 * 1000); utimesSync(f, viejo, viejo);
    const bin = fakeBin(join(dir, 'bin'), 'gentle-ai', GENTLE_OK.replace(/^/, "const require=(await import('node:module')).createRequire(import.meta.url);"));
    const ctx = runSession(dir, { SDD_GENTLE_AI_BIN: bin });
    assert.match(ctx, /regenerado \(desactualizado/);
  } finally { rm(dir); }
});

test('registro: sin gentle-ai o si el comando falla → nota (no ⚠️ ni orden de parar), usar la tabla de odd-kit', () => {
  const dir = repo(); conSkill(dir);
  try {
    const sin = runSession(dir);
    assert.match(sin, /no encuentro `gentle-ai`/);
    assert.match(sin, /tabla de odd-kit/);
    assert.doesNotMatch(sin, /⚠️ STACK/);
    const malo = fakeBin(join(dir, 'bin'), 'gentle-ai', "console.error('unknown command skill-registry');process.exit(2);");
    const ctx = runSession(dir, { SDD_GENTLE_AI_BIN: malo });
    assert.match(ctx, /skill-registry refresh` falló \(unknown command skill-registry\)/);
    assert.doesNotMatch(ctx, /⚠️ STACK/);
  } finally { rm(dir); }
});

test('skills de Gentleman: las que nombra el stack existen; las 2 nuevas están', () => {
  for (const s of ['branch-pr', 'chained-pr', 'work-unit-commits', 'judgment-day', 'skill-registry', 'issue-creation', 'cognitive-doc-design', 'skill-improver']) {
    assert.ok(existsSync(join(KIT, 'skills', s, 'SKILL.md')), s);
  }
  for (const f of ['skill-resolver.md', 'engram-convention.md', 'persistence-contract.md', 'verify-method.md', 'review-ledger-contract.md']) {
    assert.ok(existsSync(join(KIT, 'skills', '_shared', f)), f);
  }
  assert.ok(existsSync(join(KIT, 'skills', 'skill-improver', 'references', 'skill-style-guide.md')));
});
