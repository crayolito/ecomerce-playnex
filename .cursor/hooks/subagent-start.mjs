#!/usr/bin/env node
// Hook subagentStart (Cursor / Grok Build). Cero dependencias.
//
// Problema: los subagentes arrancan con contexto limpio y no reciben de forma confiable las reglas
// del proyecto; Cursor no ofrece un campo para inyectárselas. Lo único seguro es que el padre
// les pase las rutas en el prompt. Este hook revisa que el `task` del subagente las nombre.
//
// Modo (hooks/subagent-start.json → "modo"):
//   "avisar"   (por defecto) deja arrancar y te avisa a vos (user_message) cuando falta la constitución.
//   "bloquear" rechaza el arranque. Se activa SOLO después de confirmar en Cursor que `task` trae el
//              prompt entero: si `task` fuera un resumen corto, "bloquear" frenaría a todos los escritores.
//
// Exentos fijos: exploradores y utilitarios de solo lectura. La marca `[solo-lectura]` solo exime a
// `generalPurpose` y `shell`; los que escriben (jd-fix-agent, best-of-n-runner…) o juzgan (jueces,
// auditor) NUNCA se eximen. Ante una entrada ilegible, deja pasar: el hook no traba por un bug propio.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const EXENTOS = ['explore', 'browser', 'cursor-guide', 'ci-watcher'];
export const EXIMIBLES_CON_MARCA = ['generalpurpose', 'shell'];
export const REQUERIDOS = ['constitution.mdc', 'constitution-codigo.mdc'];
export const MARCA_LECTURA = '[solo-lectura]';

export function leerModo(dir = dirname(fileURLToPath(import.meta.url))) {
  try {
    const p = join(dir, 'subagent-start.json');
    if (!existsSync(p)) return 'avisar';
    return JSON.parse(readFileSync(p, 'utf8')).modo === 'bloquear' ? 'bloquear' : 'avisar';
  } catch { return 'avisar'; }
}

export function decidir(payload, modo = 'avisar') {
  const tipo = String(payload?.subagent_type ?? '').trim();
  const task = String(payload?.task ?? '');
  const t = tipo.toLowerCase();
  if (!tipo && !task) return { permission: 'allow' };
  if (EXENTOS.includes(t)) return { permission: 'allow' };
  if (EXIMIBLES_CON_MARCA.includes(t) && task.toLowerCase().includes(MARCA_LECTURA)) return { permission: 'allow' };
  const faltan = REQUERIDOS.filter((r) => !task.includes(r));
  if (faltan.length === 0) return { permission: 'allow' };
  const detalle =
    `subagente "${tipo || 'sin tipo'}" sin ${faltan.join(' ni ')} en su prompt. ` +
    'Debe ir en "## Skills to load before work": .cursor/rules/constitution.mdc y .cursor/rules/constitution-codigo.mdc ' +
    '(y constitution-fases.mdc si es alto riesgo). Solo generalPurpose/shell que no escriben ni juzgan código pueden ir con [solo-lectura].';
  if (modo === 'bloquear') return { permission: 'deny', user_message: `Rechazado por el stack: ${detalle}` };
  return { permission: 'allow', user_message: `⚠️ Aviso del stack: ${detalle}` };
}

const esMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (esMain) {
  let payload = null;
  try { payload = JSON.parse(readFileSync(0, 'utf8') || 'null'); } catch { payload = null; }
  const out = payload && typeof payload === 'object' ? decidir(payload, leerModo()) : { permission: 'allow' };
  process.stdout.write(JSON.stringify(out));
  process.exit(0);
}
