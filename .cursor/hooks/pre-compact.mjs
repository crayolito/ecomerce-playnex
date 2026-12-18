#!/usr/bin/env node
// Hook preCompact. Cero dependencias.
// Cursor va a resumir el chat (el resumen pierde detalles: listas de tareas, specs). El hook no puede
// frenarlo ni tocar al agente; solo mostrarte un mensaje A VOS (user_message), sin costo de tokens.
// Te deja listo el prompt para seguir en un chat nuevo desde el documento ODD abierto.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export function featuresAbiertas(root) {
  const dir = join(root, 'odd', 'tasks');
  if (!existsSync(dir)) return [];
  const abiertas = [];
  for (const f of readdirSync(dir)) {
    if (!f.endsWith('.md') || f.startsWith('_') || /^readme\.md$/i.test(f)) continue; // mismo filtro que sdd-gate.mjs
    try {
      const txt = readFileSync(join(dir, f), 'utf8');
      if (!/Estado:\s*cerrada/i.test(txt)) abiertas.push(`odd/tasks/${f}`);
    } catch { /* sigue */ }
  }
  return abiertas;
}

export function mensaje(p, root) {
  const pct = Number(p?.context_usage_percent);
  const uso = Number.isFinite(pct) ? ` (contexto al ${Math.round(pct)}%)` : '';
  const abiertas = featuresAbiertas(root);
  const doc = abiertas.length === 1 ? abiertas[0] : abiertas.length ? `<uno de: ${abiertas.join(', ')}>` : 'odd/tasks/<feature>.md';
  return `Cursor va a resumir este chat${uso}; el resumen puede perder detalles. ` +
    'Si después notás que el agente se pierde, abrí un chat nuevo y pegá:\n' +
    `Retomá ${doc} desde la próxima tarea sin marcar. Leé y respetá todo el stack .cursor (reglas, skills, hooks).`;
}

const esMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (esMain) {
  let out = {};
  try {
    const p = JSON.parse(readFileSync(0, 'utf8') || '{}');
    const root = (Array.isArray(p.workspace_roots) && p.workspace_roots.find((r) => existsSync(join(r, '.cursor')))) || process.cwd();
    out = { user_message: mensaje(p, root) };
  } catch { out = {}; }
  process.stdout.write(JSON.stringify(out));
  process.exit(0);
}
