#!/usr/bin/env node
// Corre un comando igual que siempre, pero al chat solo llega lo que sirve para decidir. Cero dependencias.
//   node .cursor/scripts/sdd/corto.mjs "npm run test:pagos"
// - Mismo comando, mismo directorio, MISMO exit code (un `| tail` lo pierde).
// - Salida chica: entera. Verde larga: el final + advertencias y tests saltados.
//   Roja larga: las fallas con su contexto + el final. Lo que no entra se avisa, nunca se calla.
// - La salida completa queda siempre en .sdd/salidas/ (ignorado por git y por Read: se abre por terminal; se limpia al día).
// - Mismo comando con el mismo error 2 veces: freno de bucle acá, en la salida que el agente sí lee
//   (Cursor descarta el additional_context de postToolUse en Shell).
// No es para servidores, comandos interactivos ni el recibo (sdd:verify ya imprime corto).
import { spawn } from 'node:child_process';
import { closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { constants } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LIMITE, firma, mensaje, registrar } from '../../hooks/loop-guard.mjs';

const CHICA = 60, CHICA_CHARS = 6000, FINAL_VERDE = 15, FINAL_ROJO = 60, TOPE = 160, ANCHO = 800;
const VENTANA = 2 * 3600 * 1000, UN_DIA = 24 * 3600 * 1000;
const ANSI = /\x1b\[[0-9;?]*[A-Za-z]/g;
const PASA = /^\s*(✔|✓|√|ok\b|PASS\b)/;
const CERO = /\b(0 (errors?|fail(ed|ures?|ing)?|warnings?|skipped|todo)|(errors?|fail(ed|ures?)?|skipped|todo|warnings?)[: ]+0)\b/i;
const FUERTE = /^\s*(✖|✗|×|❌|●|not ok\b|FAIL\b|failed\b|fatal\b|panic\b)|\berror( TS\d+)?\s*:|\berror TS\d+|\b\w*(Error|Exception)\b( \[\w+\])?:|^\s*(\d+:\d+\s+)?error\b|\bERR[!_]|\b[1-9]\d* (failed|failing|errors?|failures?)\b|\bfail(ed|ures?)?[: ]+[1-9]/i;
const DEBIL = /error|fail|cannot|denied|not found|exception|expected|received|actual|timed? ?out/i;
const AVISO = /\bwarn(ing)?s?\b|deprecated|⚠|\b[1-9]\d* (skipped|todo|pending)\b|\b(skipped|todo|pending)[: ]+[1-9]|# (SKIP|TODO)\b/i;

export const limpiarTexto = (t) => t.replace(ANSI, '').replace(/\r\n/g, '\n').split('\n')
  .map((l) => (l.includes('\r') ? l.split('\r').filter(Boolean).at(-1) ?? '' : l)); // barras de progreso: el último estado
const recortar = (l) => (l.length > ANCHO ? `${l.slice(0, ANCHO)} …[+${l.length - ANCHO} caracteres]` : l);

export function resumir(texto, exit) {
  const lineas = limpiarTexto(texto);
  while (lineas.length && !lineas.at(-1).trim()) lineas.pop();
  if (lineas.length <= CHICA && lineas.join('\n').length <= CHICA_CHARS) return { completa: true, texto: lineas.join('\n') };
  const falla = (l) => FUERTE.test(l) && !PASA.test(l) && !(CERO.test(l) && !/[1-9]\d* (failed|failing|errors?|failures?)\b/i.test(l));
  const ver = new Set();
  const n = lineas.length;
  const cola = exit === 0 ? FINAL_VERDE : FINAL_ROJO;
  for (let i = Math.max(0, n - cola); i < n; i++) ver.add(i);
  const idx = (f) => lineas.flatMap((l, i) => (f(l) ? [i] : []));
  const fuertes = idx(falla);
  const extra = exit === 0 ? idx((l) => AVISO.test(l) && !CERO.test(l) && !PASA.test(l) && !falla(l)) : idx((l) => DEBIL.test(l) && !PASA.test(l) && !CERO.test(l) && !falla(l));
  const tope = ver.size + (exit === 0 ? 40 : TOPE);
  const poner = (i) => { if (i >= 0 && i < n && ver.size < tope) ver.add(i); };
  fuertes.forEach(poner);                                                        // 1.º cada falla, una línea
  if (exit !== 0) for (const i of fuertes) for (let k = i - 1; k <= i + 8; k++) poner(k); // 2.º su contexto
  extra.forEach(poner);                                                          // 3.º el resto
  const out = [];
  let prev = -1;
  for (const i of [...ver].sort((a, b) => a - b)) {
    if (i > prev + 1) out.push(`   … ${i - prev - 1} líneas`);
    out.push(recortar(lineas[i]));
    prev = i;
  }
  const sinVer = fuertes.filter((i) => !ver.has(i)).length;
  const extraSinVer = extra.filter((i) => !ver.has(i)).length;
  if (sinVer) out.push(`⚠️ Hay ${sinVer} líneas de falla más que no entran acá: están en el log.`);
  if (exit === 0 && fuertes.length) out.push(`⚠️ Salió 0, pero hay ${fuertes.length} líneas que parecen fallas: revisalas antes de darlo por bueno.`);
  if (exit === 0 && extraSinVer) out.push(`⚠️ Hay ${extraSinVer} advertencias o saltados más en el log.`);
  return { completa: false, total: n, texto: out.join('\n') };
}

export function comando(args) {
  const a = args[0] === '--' ? args.slice(1) : args;
  if (a.length <= 1) return a[0] ?? '';
  const q = process.platform === 'win32' ? (s) => (/[\s"&|<>^]/.test(s) ? `"${s.replace(/"/g, '\\"')}"` : s) : (s) => (/^[\w@%+=:,./-]+$/.test(s) ? s : `'${s.replace(/'/g, `'\\''`)}'`);
  return a.map(q).join(' ');
}

function bucle(dir, cmd, exit, texto) {
  try {
    const f = join(dir, 'bucle.json');
    const estado = existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : {};
    for (const [k, v] of Object.entries(estado)) if (!(Date.now() - v.t < VENTANA)) delete estado[k];
    const ev = { clave: `Shell:${process.cwd()} $ ${cmd}`, fallo: exit !== 0, firma: exit ? firma(texto) || `exit ${exit}` : '' };
    const n = registrar(estado, ev);
    if (estado[ev.clave]) estado[ev.clave].t = Date.now();
    writeFileSync(f, JSON.stringify(estado));
    return ev.fallo && n >= LIMITE ? mensaje({ ...ev, clave: `Shell:${cmd}` }, n) : '';
  } catch { return ''; }
}

async function main() {
  const cmd = comando(process.argv.slice(2));
  if (!cmd.trim()) { console.error('Uso: node .cursor/scripts/sdd/corto.mjs "<comando>"'); process.exitCode = 2; return; }
  const dir = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '.sdd', 'salidas');
  mkdirSync(dir, { recursive: true });
  for (const f of readdirSync(dir)) { try { if (f.endsWith('.log') && Date.now() - statSync(join(dir, f)).mtimeMs > UN_DIA) rmSync(join(dir, f)); } catch { /* sigue */ } }
  const log = join(dir, `${new Date().toISOString().replace(/\D/g, '').slice(0, 17)}-${process.pid}.log`);
  const t0 = Date.now();
  console.log(`▶ ${cmd}\n  salida completa: ${log}`);
  const fd = openSync(log, 'w', 0o600); // directo a archivo: por un pipe se puede perder el final
  const exit = await new Promise((ok) => {
    const h = spawn(cmd, { shell: true, stdio: ['ignore', fd, fd] });
    const pasar = (s) => h.kill(s);
    for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, () => pasar(s));
    h.on('error', (e) => { writeFileSync(log, String(e.message)); ok(127); });
    h.on('close', (c, s) => ok(c ?? 128 + (constants.signals[s] ?? 0)));
  });
  closeSync(fd);
  const texto = readFileSync(log, 'utf8');
  const r = resumir(texto, exit);
  if (r.texto) console.log(r.texto);
  console.log(`${exit === 0 ? '✅' : '❌'} exit=${exit} (${Date.now() - t0} ms)${r.completa ? '' : ` · ${r.total} líneas; si algo no se entiende, buscá en el log por terminal (grep, tail) antes de decidir`}`);
  const b = bucle(dir, cmd, exit, texto);
  if (b) console.log(b);
  process.exitCode = exit;
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
