#!/usr/bin/env node
// Hook sessionStart (Cursor / Grok Build). Cero dependencias.
//
// Qué hace, en cada chat nuevo y ANTES del primer mensaje:
//   1. Revisa que Engram y CodeGraph estén vivos (comando de mcp.json, índice .codegraph/codegraph.db).
//   2. Trae la memoria del proyecto (`engram context --project <p>`) y la inyecta como contexto inicial.
// Gentleman hace esto con hooks en Claude Code / OpenCode / Codex / Pi; para Cursor no trae nada.
//
// Respaldo: si el contexto del hook no llega al agente (bug reportado en Cursor, motivo por el que la
// Ronda 5 lo descartó), engram.mdc ordena "si no hay bloque del hook, mem_context vos". Nunca se pierde nada.
//
// Nunca rompe la sesión: ante cualquier error emite un aviso y sale 0.
// Salida (stdout): { "additional_context": "<texto>" } — campo documentado de sessionStart.
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { delimiter, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const TIMEOUT_MS = Number(process.env.SDD_HOOK_TIMEOUT_MS) || 8000;
// ~1.5k tokens: alcanza para el contexto reciente; lo demás se pide con mem_search.
const MAX_CHARS = Number(process.env.SDD_HOOK_MAX_CHARS) || 6000;
const isWin = process.platform === 'win32';

function readStdin() {
  try { return JSON.parse(readFileSync(0, 'utf8') || '{}'); } catch { return {}; }
}

export function projectRoot() {
  const fromEnv = (process.env.CURSOR_PROJECT_DIR || process.env.WORKSPACE_FOLDER_PATHS || '')
    .split(delimiter).map((s) => s.trim()).find((p) => p && existsSync(join(p, '.cursor')));
  if (fromEnv) return resolve(fromEnv);
  const git = spawnSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8', timeout: 3000 });
  if (git.status === 0 && git.stdout.trim()) return resolve(git.stdout.trim());
  return process.cwd();
}

export function findBinary(cmd, root = process.cwd()) {
  if (!cmd) return null;
  if (isAbsolute(cmd)) return existsSync(cmd) ? cmd : null;
  if (cmd.includes('/') || cmd.includes('\\')) { const p = resolve(root, cmd); return existsSync(p) ? p : null; }
  const exts = isWin ? ['', ...(process.env.PATHEXT || '.EXE;.CMD;.BAT').toLowerCase().split(';')] : [''];
  for (const dir of (process.env.PATH || '').split(delimiter)) {
    for (const ext of exts) {
      const p = join(dir, cmd + ext);
      try { if (statSync(p).isFile()) return p; } catch { /* sigue */ }
    }
  }
  return null;
}

// `cmd /c codegraph.cmd ...` (Windows): lo que hay que comprobar es el script, no `cmd`.
export function resolveCommand(command, args = []) {
  const name = String(command || '').split(/[\\/]/).pop().toLowerCase();
  if ((name === 'cmd' || name === 'cmd.exe') && /^\/c$/i.test(args[0] ?? '') && args[1]) {
    return { target: args[1], rest: args.slice(2) };
  }
  return { target: command, rest: args };
}

export function argValue(args, flag) {
  const i = args.indexOf(flag);
  if (i >= 0 && args[i + 1]) return args[i + 1];
  const eq = args.find((a) => a.startsWith(flag + '='));
  return eq ? eq.slice(flag.length + 1) : null;
}

// Worktree enlazado: su git-dir no es el git-common-dir del repo principal.
function enWorktree(root) {
  const r = spawnSync('git', ['rev-parse', '--git-dir', '--git-common-dir'], { cwd: root, encoding: 'utf8', timeout: 3000 });
  if (r.status !== 0) return false;
  const [dir, common] = r.stdout.trim().split('\n').map((p) => resolve(root, p.trim()));
  return Boolean(dir && common && dir !== common);
}

function runBinary(bin, args, cwd) {
  // .cmd/.bat solo se ejecutan vía shell en Windows.
  if (/\.(cmd|bat)$/i.test(bin)) {
    const q = (s) => `"${String(s).replace(/"/g, '""')}"`;
    const r = spawnSync([q(bin), ...args.map(q)].join(' '), { cwd, encoding: 'utf8', timeout: TIMEOUT_MS, shell: true });
    // Al vencer el tiempo se mata cmd.exe pero su hijo (engram) sigue vivo: se mata el árbol entero.
    if ((r.error?.code === 'ETIMEDOUT' || r.signal) && isWin && r.pid) {
      spawnSync('taskkill', ['/PID', String(r.pid), '/T', '/F'], { stdio: 'ignore', timeout: 5000 });
    }
    return r;
  }
  return spawnSync(bin, args, { cwd, encoding: 'utf8', timeout: TIMEOUT_MS });
}

function engramProjectFromConfig(root) {
  try { return JSON.parse(readFileSync(join(root, '.engram', 'config.json'), 'utf8')).project_name?.trim() || null; }
  catch { return null; }
}

// Fecha de modificación más nueva entre los SKILL.md del proyecto (para saber si el registro quedó viejo).
function ultimaSkill(root) {
  let max = 0;
  const base = join(root, '.cursor', 'skills');
  const recorrer = (dir, nivel) => {
    if (nivel > 3) return;
    let items = [];
    try { items = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const it of items) {
      const p = join(dir, it.name);
      if (it.isDirectory()) recorrer(p, nivel + 1);
      else if (it.name === 'SKILL.md') { try { max = Math.max(max, statSync(p).mtimeMs); } catch { /* sigue */ } }
    }
  };
  recorrer(base, 0);
  return max;
}

export function registroDeSkills(root) {
  const file = join(root, '.atl', 'skill-registry.md');
  let mtime = 0;
  try { mtime = statSync(file).mtimeMs; } catch { /* no existe */ }
  if (mtime && mtime >= ultimaSkill(root)) return { estado: 'Registro de skills al día' };
  const motivo = mtime ? 'desactualizado (hay skills más nuevas)' : 'no existía';
  // SDD_GENTLE_AI_BIN: solo para tests ("" = no instalado). En uso normal se busca en el PATH.
  const forzado = process.env.SDD_GENTLE_AI_BIN;
  const bin = forzado === undefined ? findBinary('gentle-ai', root) : forzado && existsSync(forzado) ? forzado : null;
  if (!bin) {
    return { nota: `Registro de skills (.atl/skill-registry.md) ${motivo} y no encuentro \`gentle-ai\` en el PATH para regenerarlo. Elegí las skills con la tabla de odd-kit.mdc y pasá sus rutas igual.` };
  }
  const r = runBinary(bin, ['skill-registry', 'refresh', '--cwd', root], root);
  if (r.status === 0 && existsSync(file)) return { estado: `Registro de skills regenerado (${motivo})` };
  const err = `${r.stdout || ''}\n${r.stderr || ''}`.trim().split('\n').filter(Boolean).slice(-2).join(' | ');
  return { nota: `Registro de skills ${motivo}: \`gentle-ai skill-registry refresh\` falló${err ? ` (${err})` : ''}. Elegí las skills con la tabla de odd-kit.mdc.` };
}

export function main() {
  const root = projectRoot();
  const avisos = [];
  const estado = [];
  let memoria = '';

  let servers = {};
  try {
    servers = JSON.parse(readFileSync(join(root, '.cursor', 'mcp.json'), 'utf8')).mcpServers ?? {};
  } catch {
    avisos.push('No pude leer `.cursor/mcp.json`: no sé cómo arrancar Engram ni CodeGraph.');
  }
  const hayServers = Object.keys(servers).length > 0;

  // --- Engram ---
  const eng = servers.engram;
  if (eng) {
    const { target } = resolveCommand(eng.command, eng.args ?? []);
    const bin = findBinary(target, root);
    const project = argValue(eng.args ?? [], '--project');
    const configurado = engramProjectFromConfig(root);
    if (!bin) {
      avisos.push(`Engram: no encuentro \`${target}\` (comando de mcp.json).`);
    } else if (project && configurado && project !== configurado) {
      // Memoria de otro proyecto = contexto falso. No se inyecta.
      avisos.push(`Engram: mcp.json usa --project ${project} pero .engram/config.json dice ${configurado}. No inyecté memoria para no mezclar proyectos.`);
    } else {
      const r = runBinary(bin, ['context', ...(project ? ['--project', project] : [])], root);
      const salida = `${r.stdout || ''}\n${r.stderr || ''}`;
      if (r.error?.code === 'ETIMEDOUT' || r.signal) {
        avisos.push(`Engram: \`engram context\` no respondió en ${TIMEOUT_MS / 1000} s.`);
      } else if (r.status !== 0 && /unknown project/i.test(salida)) {
        estado.push(`Engram OK (proyecto ${project ?? configurado ?? '?'} sin memorias todavía)`);
      } else if (r.status !== 0) {
        const err = salida.trim().split('\n').filter(Boolean).slice(-3).join(' | ');
        avisos.push(`Engram: \`engram context\` salió con código ${r.status}${err ? ` (${err})` : ''}.`);
      } else {
        estado.push(`Engram OK${project ? ` (proyecto ${project})` : ''}`);
        memoria = (r.stdout || '').trim();
        if (memoria.length > MAX_CHARS) {
          memoria = memoria.slice(0, MAX_CHARS) + '\n… [recortado por el hook: lo que falte, con mem_search]';
        }
      }
    }
  } else if (hayServers) {
    avisos.push('Engram no está en `.cursor/mcp.json`.');
  }

  // --- CodeGraph ---
  // `.codegraph/` puede existir sin índice (p. ej. un .gitignore versionado adentro): manda el .db.
  const cg = servers.codegraph;
  if (cg) {
    const { target } = resolveCommand(cg.command, cg.args ?? []);
    if (!findBinary(target, root)) avisos.push(`CodeGraph: no encuentro \`${target}\` (comando de mcp.json).`);
    else if (existsSync(join(root, '.codegraph', 'codegraph.db'))) estado.push('CodeGraph OK');
    else if (enWorktree(root)) estado.push('CodeGraph: worktree sin índice propio (normal salvo `"codegraph": true` en sdd.worktrees.json) → herramientas normales');
    else avisos.push('CodeGraph: no hay índice (`.codegraph/codegraph.db`) en este repo; se crea con `codegraph init`.');
  } else if (hayServers) {
    avisos.push('CodeGraph no está en `.cursor/mcp.json`.');
  }

  // --- Registro de skills de Gentleman (.atl/skill-registry.md) ---
  // Nadie lo generaba: sin él, cada delegación busca en Engram, no lo encuentra y avisa. Lo crea o lo
  // actualiza el comando oficial `gentle-ai skill-registry refresh` (nunca un índice hecho a mano).
  const notas = [];
  const reg = registroDeSkills(root);
  if (reg.estado) estado.push(reg.estado);
  if (reg.nota) notas.push(reg.nota);

  const partes = ['## Arranque del stack (hook sessionStart)'];
  if (estado.length) partes.push(estado.join(' · '));
  if (avisos.length) {
    partes.push(
      '⚠️ STACK con problemas:\n' + avisos.map((a) => `- ${a}`).join('\n') +
      '\nRegla (engram.mdc / codegraph.mdc): intentá repararlo UNA vez; si no se puede, PARÁ y preguntale al dev si sigue sin eso. Decíselo en tu primera respuesta.',
    );
  }
  if (notas.length) partes.push(notas.map((n) => `ℹ️ ${n}`).join('\n'));
  if (memoria) {
    partes.push('### ENGRAM — contexto inicial (ya equivale a `mem_context`: no lo vuelvas a llamar salvo tras compactación)\n' + memoria);
  }
  return partes.join('\n\n');
}

const esMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (esMain) {
  readStdin(); // el payload no hace falta; se consume para no dejar el pipe colgado
  let out;
  try {
    out = { additional_context: main() };
  } catch (e) {
    out = { additional_context: `## Arranque del stack (hook sessionStart)\n⚠️ El hook falló (${e?.message ?? e}). Llamá \`mem_context\` vos y revisá Engram/CodeGraph.` };
  }
  process.stdout.write(JSON.stringify(out));
  process.exit(0);
}
