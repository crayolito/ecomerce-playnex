#!/usr/bin/env node
// Hook postToolUse (Shell) + postToolUseFailure (todas). Cero dependencias.
//
// Freno de bucles: en el foro de Cursor hay agentes que repitieron el mismo intento fallido hasta quemar
// millones de tokens. Este hook cuenta, por conversación, las fallas IGUALES (misma herramienta + misma
// entrada + misma firma de error). A la 2.ª le dice al agente que pare, explique y pregunte.
// Un éxito del mismo comando borra la cuenta. No bloquea nada: solo agrega contexto.
//
// Estado: .sdd/hooks/loop-<conversation_id>.json (.sdd/ está en .gitignore). Se limpian los de más de 1 día.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const LIMITE = 2;

function parse(s) { try { return JSON.parse(s); } catch { return null; } }

// Firma del error: TODAS las líneas de error (sin colores ni números, que cambian entre intentos),
// sin las líneas de resumen ("Found 1 error in a.ts:1", "Tests: 1 failed"…) que se repiten aunque el
// error sea otro. Si no hay líneas de error, la última línea con contenido.
const ANSI = /\x1b\[[0-9;]*[A-Za-z]/g;
const RESUMEN = /^(found \d+ errors?\b|errors? +files?\b|tests?:|test (files|suites):|suites?:|\d+ (passing|failing|pending|tests?)\b|#\s*(tests|pass|fail|skipped)\b|npm (err!|error)|error command failed|elifecycle|exit \d+)/i;
const ES_ERROR = /error|fail|cannot|not found|denied|✖|❌|exception/i;
export function firma(texto) {
  const lineas = String(texto ?? '').replace(ANSI, '').split('\n').map((l) => l.trim()).filter(Boolean)
    .filter((l) => !RESUMEN.test(l));
  const norm = (l) => l.replace(/\d+/g, '#').replace(/\s+/g, ' ');
  const errores = [...new Set(lineas.filter((l) => ES_ERROR.test(l)).map(norm))].sort();
  const base = errores.length ? errores.join(' | ') : norm(lineas.at(-1) ?? '');
  return base.slice(0, 300);
}

// Devuelve { clave, fallo, firma } o null si el evento no aplica.
export function clasificar(p) {
  const tool = String(p?.tool_name ?? '');
  const input = typeof p?.tool_input === 'string' ? p.tool_input : JSON.stringify(p?.tool_input ?? {});
  const cmd = tool === 'Shell' ? String(p?.tool_input?.command ?? input) : input;
  const clave = `${tool}:${cmd.replace(/\s+/g, ' ').trim()}`.slice(0, 400);
  if (p?.hook_event_name === 'postToolUseFailure' || 'error_message' in (p ?? {})) {
    if (p?.is_interrupt || p?.failure_type === 'permission_denied') return null; // los frena el dev, no un bucle
    return { clave, fallo: true, firma: firma(`${p?.failure_type ?? ''} ${p?.error_message ?? ''}`) };
  }
  if (tool !== 'Shell') return null;
  const out = typeof p?.tool_output === 'string' ? parse(p.tool_output) ?? { stdout: p.tool_output } : p?.tool_output ?? {};
  const exit = out.exitCode ?? out.exit_code;
  if (exit === 0) return { clave, fallo: false };
  if (exit === undefined || exit === null) return null;
  // El código de salida solo firma si no hay salida: si no, taparía el error real ("exit 1" en todos).
  return { clave, fallo: true, firma: firma(`${out.stderr ?? ''}\n${out.stdout ?? ''}`) || `exit ${exit}` };
}

export function registrar(estado, ev) {
  const prev = estado[ev.clave];
  if (!ev.fallo) { delete estado[ev.clave]; return 0; }
  const n = prev && prev.firma === ev.firma ? prev.n + 1 : 1;
  estado[ev.clave] = { firma: ev.firma, n };
  return n;
}

export function mensaje(ev, n) {
  const cmd = ev.clave.replace(/^[^:]*:/, '').slice(0, 120);
  return `⚠️ Freno de bucle del stack: \`${cmd}\` falló ${n} veces con el mismo error (${ev.firma || 'sin detalle'}). ` +
    'No lo repitas igual. Pará, explicale al dev la causa probable y qué probarías distinto, y preguntale cómo seguir.';
}

function root(p) {
  const w = Array.isArray(p?.workspace_roots) ? p.workspace_roots.find((r) => existsSync(join(r, '.cursor'))) : null;
  return w ?? process.cwd();
}

function limpiar(dir) {
  try {
    for (const f of readdirSync(dir)) {
      const p = join(dir, f);
      if (Date.now() - statSync(p).mtimeMs > 24 * 3600 * 1000) rmSync(p, { force: true });
    }
  } catch { /* nada */ }
}

const esMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (esMain) {
  let out = {};
  try {
    const p = parse(readFileSync(0, 'utf8') || 'null');
    const ev = p && clasificar(p);
    if (ev) {
      const dir = join(root(p), '.sdd', 'hooks');
      mkdirSync(dir, { recursive: true });
      limpiar(dir);
      const id = String(p.conversation_id ?? 'sin-id').replace(/[^\w-]/g, '_');
      const file = join(dir, `loop-${id}.json`);
      const estado = existsSync(file) ? parse(readFileSync(file, 'utf8')) ?? {} : {};
      const n = registrar(estado, ev);
      writeFileSync(file, JSON.stringify(estado));
      if (ev.fallo && n >= LIMITE) out = { additional_context: mensaje(ev, n) };
    }
  } catch { out = {}; }
  process.stdout.write(JSON.stringify(out));
  process.exit(0);
}
