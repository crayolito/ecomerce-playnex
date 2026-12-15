// wt-lib.mjs — registro de worktrees del kit (lo usan wt.mjs y verify-receipt.mjs). Cero dependencias.
//
// El registro vive en <git-common-dir>/sdd-worktrees.json: es compartido por TODOS los checkouts
// del repo y no se commitea. Un worktree que no está acá no es del kit (verify-receipt lo rechaza).

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

export const gitIn = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

/** Rutas del repo vistas desde cwd: toplevel de este checkout, git-dir común y repo principal. */
export function repoPaths(cwd = process.cwd()) {
  const top = gitIn(cwd, 'rev-parse', '--show-toplevel');
  const gitDir = resolve(top, gitIn(cwd, 'rev-parse', '--git-dir'));
  const commonDir = resolve(top, gitIn(cwd, 'rev-parse', '--git-common-dir'));
  return { top, gitDir, commonDir, mainRoot: dirname(commonDir), linked: gitDir !== commonDir };
}

export const registryPath = (commonDir) => join(commonDir, 'sdd-worktrees.json');

export function loadRegistry(commonDir) {
  const p = registryPath(commonDir);
  if (!existsSync(p)) return { version: 1, entries: {} };
  try {
    const r = JSON.parse(readFileSync(p, 'utf8'));
    return { version: 1, entries: r.entries ?? {} };
  } catch {
    throw new Error(`registro ilegible: ${p} (arreglalo o borralo; los worktrees quedan, pero sin slot)`);
  }
}

export function saveRegistry(commonDir, reg) {
  const p = registryPath(commonDir);
  const tmp = `${p}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(reg, null, 2) + '\n');
  renameSync(tmp, p); // atómico: dos agentes no dejan un JSON a medias
}

/**
 * Candado entre procesos (dos agentes corriendo wt a la vez). mkdir es atómico.
 * Un candado de un proceso muerto o de más de 10 min se considera abandonado y se rompe.
 */
export function withLock(commonDir, fn, { waitMs = 60000 } = {}) {
  const dir = join(commonDir, 'sdd-worktrees.lock');
  const t0 = Date.now();
  for (;;) {
    try {
      mkdirSync(dir);
      writeFileSync(join(dir, 'owner'), `${process.pid} ${Date.now()}`);
      break;
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      let stale = false;
      try {
        const [pid, at] = readFileSync(join(dir, 'owner'), 'utf8').split(' ').map(Number);
        try { process.kill(pid, 0); } catch (k) { if (k.code === 'ESRCH') stale = true; }
        if (Date.now() - at > 600000) stale = true;
      } catch {
        try { stale = Date.now() - statSync(dir).mtimeMs > 5000; } catch { /* lo soltaron recién */ }
      }
      if (stale) { rmSync(dir, { recursive: true, force: true }); continue; }
      if (Date.now() - t0 > waitMs) throw new Error(`otro wt está trabajando (candado ${dir}); si no hay ninguno corriendo, borralo`);
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
    }
  }
  try { return fn(); } finally { rmSync(dir, { recursive: true, force: true }); }
}

const real = (p) => { try { return realpathSync(p); } catch { return resolve(p); } };
export const sameDir = (a, b) => real(a) === real(b);

/** "./src\\x/**" → "src/x/**": el mismo glob escrito distinto no puede esquivar el chequeo de choques. */
export const normGlob = (g) => g.trim().replace(/\\/g, '/').replace(/^(\.\/)+/, '').replace(/\/{2,}/g, '/');

export function entryForPath(reg, dir) {
  return Object.values(reg.entries).find((e) => sameDir(e.path, dir)) ?? null;
}

export const DEFAULT_CFG = {
  max: 3,
  main: 'main',
  dir: '../{repo}.wt',
  branchPrefix: 'feat/',
  port: { env: 'PORT', base: 3000 },
  copy: ['.env', '.env.local'],
  install: 'npm ci',
  db: { env: [], name: '{repo}_s{slot}_test', create: '', drop: '', migrate: '' },
  hotspots: ['package.json', 'package-lock.json', 'pnpm-lock.yaml', 'yarn.lock'],
  codegraph: false,
  staleDays: 7,
};

export function loadConfig(mainRoot) {
  const p = join(mainRoot, '.cursor', 'sdd.worktrees.json');
  const raw = existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : {};
  return {
    ...DEFAULT_CFG,
    ...raw,
    port: { ...DEFAULT_CFG.port, ...(raw.port ?? {}) },
    db: { ...DEFAULT_CFG.db, ...(raw.db ?? {}) },
    _path: existsSync(p) ? p : null,
  };
}

export const fill = (tpl, vars) => String(tpl).replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));

/** Cambia SOLO el nombre de la base en una URL postgres://…/<db>?… */
export function withDbName(url, name) {
  const u = new URL(url);
  u.pathname = '/' + name;
  return u.toString();
}

/** Parser mínimo de .env: KEY=VALUE, comillas opcionales, ignora comentarios. */
export function parseEnv(text) {
  const out = {};
  for (const line of String(text).split(/\r?\n/)) {
    const m = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!m) continue;
    let v = m[2];
    if (/^".*"$|^'.*'$/.test(v)) v = v.slice(1, -1);
    out[m[1]] = v;
  }
  return out;
}

/** Pone KEY=VALUE en el texto de un .env (reemplaza la línea o la agrega al final). */
export function setEnvLine(text, key, value) {
  const re = new RegExp(`^(\\s*(?:export\\s+)?${key}\\s*=).*$`, 'm');
  if (re.test(text)) return text.replace(re, `$1${value}`);
  return (text && !text.endsWith('\n') ? text + '\n' : text) + `${key}=${value}\n`;
}

// --- globs: mismo matcher que sdd-gate.mjs ---
export function globToRegex(glob) {
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*') {
      if (glob[i + 1] === '*') {
        i++;
        if (glob[i + 1] === '/') { i++; re += '(?:.*/)?'; } else re += '.*';
      } else re += '[^/]*';
    } else if (c === '?') re += '[^/]';
    else re += c.replace(/[.+^${}()|[\]\\/]/g, '\\$&');
  }
  return new RegExp(`^${re}$`);
}
export const matchAny = (file, globs) => globs.some((g) => globToRegex(g).test(file));
/** Parte literal de un glob (antes del primer comodín). "src/features/wallet/**" → "src/features/wallet/" */
export const literalPrefix = (g) => g.split(/[*?]/)[0];
/** Un path de ejemplo que el glob acepta: "**\/features/wallet/**" → "features/wallet/x". */
export const sampleOf = (g) =>
  g.replace(/\*\*\//g, '').replace(/\/\*\*$/, '/x').replace(/\*\*/g, 'x').replace(/[*?]/g, 'x');
/** Mismo criterio que sdd-gate: con comodines, menos de 2 segmentos literales no acota nada. */
export const tooBroad = (g) => /[*?]/.test(g) && g.split('/').filter((s) => s && !/[*?]/.test(s)).length < 2;
/**
 * Dos globs se pisan si uno acepta un path de ejemplo del otro, o si la parte literal de uno
 * es prefijo de la del otro. Conservador a propósito: ante la duda, choque (la feature espera).
 */
export const globsOverlap = (a, b) => {
  if (globToRegex(a).test(sampleOf(b)) || globToRegex(b).test(sampleOf(a))) return true;
  const pa = literalPrefix(a), pb = literalPrefix(b);
  return pa !== '' && pb !== '' && (pa.startsWith(pb) || pb.startsWith(pa));
};
