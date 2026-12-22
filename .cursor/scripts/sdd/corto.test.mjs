// corto.mjs: acorta la salida sin cambiar el resultado ni callar una falla.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { comando, resumir } from './corto.mjs';

const KIT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const R = mkdtempSync(join(tmpdir(), 'corto-'));
after(() => rmSync(R, { recursive: true, force: true }));
mkdirSync(join(R, '.cursor/scripts/sdd'), { recursive: true });
mkdirSync(join(R, '.cursor/hooks'), { recursive: true });
cpSync(join(KIT, 'scripts/sdd/corto.mjs'), join(R, '.cursor/scripts/sdd/corto.mjs'));
cpSync(join(KIT, 'hooks/loop-guard.mjs'), join(R, '.cursor/hooks/loop-guard.mjs'));
const CORTO = join(R, '.cursor/scripts/sdd/corto.mjs');
const guion = (nombre, js) => { writeFileSync(join(R, nombre), js); return `node ${nombre}`; };
const correr = (...a) => { const r = spawnSync('node', [CORTO, ...a], { cwd: R, encoding: 'utf8' }); return { ...r, log: r.stdout.match(/salida completa: (.+)/)?.[1] }; };
const relleno = (n, f = (i) => `✔ devuelve error ${i} si falta stock`) => Array.from({ length: n }, (_, i) => f(i));

test('corto: conserva el exit code (0, 1, 3) y pasa los argumentos tal cual', () => {
  for (const c of [0, 1, 3]) assert.equal(correr(guion('e.mjs', `process.exit(${c})`)).status, c);
  const r = correr('--', 'node', '-e', 'console.log(process.argv[1])', "a b'c $HOME");
  assert.match(r.stdout, /a b'c \$HOME/);
  assert.equal(correr().status, 2);
  assert.equal(comando(['npm run x && echo "y"']), 'npm run x && echo "y"');
});

test('corto: salida chica sale entera; el log siempre queda completo', () => {
  const r = correr(guion('c.mjs', 'console.log("uno\\ndos");console.error("tres")'));
  for (const s of ['uno', 'dos', 'tres', '✅ exit=0']) assert.ok(r.stdout.includes(s), s);
  const g = correr(guion('g.mjs', 'for(let i=0;i<5000;i++)console.log("linea "+i);process.exit(1)'));
  assert.equal(readFileSync(g.log, 'utf8').trim().split('\n').length, 5000);
  assert.ok(g.stdout.length < 6000, `${g.stdout.length}`);
});

test('corto: rojo largo muestra la falla aunque esté al principio, al medio o al final', () => {
  const fallas = ['✖ cobra dos veces el mismo pedido', 'src/a.ts(3,1): error TS2322: Type string', 'not ok 4 - stock negativo', 'FAIL src/pago.test.ts', '  12:5  error  no-unused-vars', 'TypeError: x is not a function', 'npm ERR! code 1', 'AssertionError [ERR_ASSERTION]: 1 !== 2'];
  for (const f of fallas) for (const pos of [0, 1000, 1999]) {
    const l = relleno(2000); l.splice(pos, 0, f, '    esperado 1, recibido 2');
    const t = resumir(l.join('\n'), 1).texto;
    assert.ok(t.includes(f), `${f} en ${pos}`);
    assert.ok(t.includes('esperado 1, recibido 2'), `contexto de ${f} en ${pos}`);
  }
});

test('corto: si no entran todas las fallas, lo dice con el número', () => {
  const r = resumir(relleno(900, (i) => `✖ falla ${i}`).join('\n'), 1);
  const vistas = r.texto.match(/^✖ falla/gm).length;
  assert.equal(Number(r.texto.match(/Hay (\d+) líneas de falla más/)[1]) + vistas, 900);
});

test('corto: verde largo muestra final, advertencias y saltados; un 0 con fallas adentro avisa', () => {
  const l = relleno(500); l[100] = 'warning: índice sin usar'; l[200] = 'ℹ skipped 3'; l.push('ℹ fail 0', 'ℹ pass 500');
  const t = resumir(l.join('\n'), 0).texto;
  for (const s of ['warning: índice sin usar', 'ℹ skipped 3', 'ℹ pass 500']) assert.ok(t.includes(s), s);
  assert.ok(!t.includes('parecen fallas'), t);
  l[300] = '✖ cobro duplicado';
  const m = resumir(l.join('\n'), 0).texto;
  assert.ok(m.includes('✖ cobro duplicado') && m.includes('parecen fallas'));
  const muchas = resumir(relleno(300, (i) => `warning ${i}`).join('\n'), 0).texto;
  assert.match(muchas, /advertencias o saltados más/);
});

test('corto: colores, barras de progreso y líneas gigantes no tapan la falla', () => {
  const l = relleno(300); l[50] = '\x1b[31m✖ rojo con color\x1b[0m'; l[60] = '10%\r50%\rError: se cortó la descarga'; l[70] = `Error: ${'x'.repeat(5000)}`;
  const t = resumir(l.join('\n'), 1).texto;
  assert.ok(t.includes('✖ rojo con color') && t.includes('Error: se cortó la descarga'));
  assert.match(t, /\[\+\d+ caracteres\]/);
});

test('corto: mismo error 2 veces → freno de bucle; un verde reinicia', () => {
  const c = guion('b.mjs', 'import{existsSync}from"node:fs";if(existsSync("ok"))process.exit(0);console.log("Error: igual");process.exit(1)');
  assert.ok(!correr(c).stdout.includes('Freno de bucle'));
  assert.match(correr(c).stdout, /Freno de bucle/);
  writeFileSync(join(R, 'ok'), ''); assert.equal(correr(c).status, 0); rmSync(join(R, 'ok'));
  assert.ok(!correr(c).stdout.includes('Freno de bucle'));
});

test('corto: comando inexistente y proceso cortado no quedan en verde', { skip: process.platform === 'win32' }, async () => {
  assert.equal(correr('comando-que-no-existe-xyz').status, 127);
  assert.notEqual(correr('kill -9 $$').status, 0);
  const p = spawn('node', [CORTO, 'exec sleep 30'], { cwd: R, stdio: ['ignore', 'pipe', 'ignore'] });
  await new Promise((ok) => p.stdout.once('data', ok));
  await new Promise((ok) => setTimeout(ok, 300));
  p.kill('SIGTERM');
  assert.equal(await new Promise((ok) => p.on('close', ok)), 143);
});

test('corto: dos a la vez no se pisan el log', async () => {
  const c = guion('p.mjs', 'console.log("soy "+process.argv[2])');
  const salidas = await Promise.all(['a', 'b', 'c'].map((x) => new Promise((ok) => { let o = ''; const p = spawn('node', [CORTO, `${c} ${x}`], { cwd: R }); p.stdout.on('data', (d) => (o += d)); p.on('close', () => ok([x, o])); })));
  for (const [x, o] of salidas) assert.equal(readFileSync(o.match(/salida completa: (.+)/)[1], 'utf8').trim(), `soy ${x}`);
  assert.ok(existsSync(join(R, '.sdd/salidas')) && readdirSync(join(R, '.sdd/salidas')).length > 3);
});
