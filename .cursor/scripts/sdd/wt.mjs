#!/usr/bin/env node
// wt.mjs — worktrees del kit: varias features en paralelo SIN pisarse y SIN acumular basura.
// Cero dependencias. Config: .cursor/sdd.worktrees.json (local del proyecto).
//
//   node .cursor/scripts/sdd/wt.mjs new <feature> --paths "<glob>,<glob>" --dev-dijo "<palabras del dev>" [--hotspots] [--forzar "<palabras del dev>"]
//   node .cursor/scripts/sdd/wt.mjs status [--check]        ← qué hay abierto, huérfanos, ramas colgadas, choques
//   node .cursor/scripts/sdd/wt.mjs paths <feature> --paths "<globs>"   ← declarar paths (worktree abierto desde Cursor)
//   node .cursor/scripts/sdd/wt.mjs done <feature>           ← tras el merge: borra worktree + rama + BD del slot
//   node .cursor/scripts/sdd/wt.mjs done <feature> --descartar --dev-dijo "<palabras>"   ← tirar trabajo sin mergear
//   node .cursor/scripts/sdd/wt.mjs gc                       ← limpia lo que quedó colgado (nunca borra trabajo sin mergear)
//   node .cursor/scripts/sdd/wt.mjs env | exec -- <cmd…>     ← variables del slot (PORT, BD) / correr con ellas
//   node .cursor/scripts/sdd/wt.mjs setup                    ← lo llama Cursor (.cursor/worktrees.json) al crear un worktree
//
// Reglas que este script hace cumplir (no la buena voluntad del agente):
//   - tope de worktrees vivos (cfg.max); un slot = un puerto + una BD propia
//   - nadie abre una feature cuyos paths se pisan con otra abierta (o con lo que esa ya cambió)
//   - archivos calientes (lockfile, package.json, migraciones…) de a una feature por vez
//   - sin la cita del dev no se crea nada; queda en el log de bypass
//   - done solo borra lo ya mergeado y limpio; lo no mergeado exige --descartar + cita

import { spawnSync } from 'node:child_process';
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import {
  entryForPath, fill, gitIn, globsOverlap, loadConfig, loadRegistry, matchAny, normGlob, parseEnv,
  repoPaths, saveRegistry, setEnvLine, tooBroad, withDbName, withLock,
} from './wt-lib.mjs';

const argv = process.argv.slice(2);
const cmd = argv[0];
const flag = (name) => argv.includes(name);
const opt = (name) => { const i = argv.indexOf(name); return i > 0 ? argv[i + 1] : undefined; };
class Exit { constructor(code, lines) { this.code = code; this.lines = lines; } }
// die lanza (no process.exit): así el candado de withLock se suelta en su finally.
const die = (code, ...lines) => { throw new Exit(code, lines); };
const tryGit = (cwd, ...a) => { try { return gitIn(cwd, ...a); } catch { return null; } };
const isMerged = (root, branch, main) => spawnSync('git', ['merge-base', '--is-ancestor', branch, main], { cwd: root }).status === 0;
const branchExists = (root, b) => spawnSync('git', ['show-ref', '--verify', '--quiet', `refs/heads/${b}`], { cwd: root }).status === 0;
const citaOk = (s) => typeof s === 'string' && s.trim().length >= 4;
const now = () => new Date().toISOString();

// Eventos normales (abrir, cerrar, setup): log local en el .git compartido. NO toca archivos
// trackeados: así abrir un worktree no ensucia el repo principal donde otro agente está trabajando.
function wtLog(commonDir, msg) {
  appendFileSync(join(commonDir, 'sdd-worktrees.log'), `${now()} ${msg.replace(/\n/g, ' ')}\n`);
}

// Excepciones del dev (forzar un choque, descartar trabajo): al log de bypass trackeado de `root`.
function bypassLog(mainRoot, msg) {
  let rel = 'odd/tasks/_bypass.log';
  try { rel = JSON.parse(readFileSync(join(mainRoot, '.cursor', 'sdd.paths.json'), 'utf8')).bypassLog ?? rel; } catch { /* default */ }
  const p = join(mainRoot, rel);
  mkdirSync(dirname(p), { recursive: true });
  appendFileSync(p, `${now()} ${msg.replace(/\n/g, ' ')}\n`);
}

function changedOnBranch(mainRoot, main, branch) {
  const out = tryGit(mainRoot, 'diff', '--name-only', `${main}...${branch}`);
  return out ? out.split('\n').filter(Boolean) : [];
}

function sh(command, cwd, env) {
  const r = spawnSync(command, { cwd, shell: true, encoding: 'utf8', env });
  return { ok: r.status === 0, out: ((r.stdout ?? '') + (r.stderr ?? '')).split('\n').filter(Boolean).slice(-8).join('\n') };
}

// ---------- aprovisionar un slot: .env, puerto, BD, dependencias ----------
function provision(P, cfg, e) {
  const warnings = [];
  const errors = [];
  const repo = basename(P.mainRoot);
  e.port = cfg.port.base + e.slot;
  e.db = cfg.db.env.length ? fill(cfg.db.name, { repo, slot: e.slot, feature: e.feature }) : null;
  e.env = { [cfg.port.env]: String(e.port) };

  // 1) copiar archivos ignorados que el checkout nuevo no trae (.env…)
  const copied = [];
  for (const rel of cfg.copy) {
    const src = join(P.mainRoot, rel), dst = join(e.path, rel);
    if (!existsSync(src)) continue;
    if (!existsSync(dst)) { mkdirSync(dirname(dst), { recursive: true }); copyFileSync(src, dst); }
    copied.push(rel);
    if (spawnSync('git', ['check-ignore', '-q', rel], { cwd: e.path }).status !== 0)
      warnings.push(`${rel} NO está en .gitignore: el recibo lo va a ver como archivo sin trackear`);
  }

  // 2) BD propia: reescribir el nombre de base en las variables configuradas
  const found = {};
  for (const rel of copied) {
    const vars = parseEnv(readFileSync(join(e.path, rel), 'utf8'));
    for (const k of cfg.db.env) if (vars[k] && !found[k]) found[k] = vars[k];
  }
  for (const k of cfg.db.env) {
    const base = found[k] ?? process.env[k];
    if (!base) { warnings.push(`${k} no aparece en ${cfg.copy.join(', ')} ni en el entorno: el slot no tiene BD propia`); continue; }
    try { e.env[k] = withDbName(base, e.db); } catch { errors.push(`${k} no es una URL válida; no puedo cambiarle la base`); }
  }
  for (const rel of copied) {
    const p = join(e.path, rel);
    let text = readFileSync(p, 'utf8');
    const vars = parseEnv(text);
    for (const [k, v] of Object.entries(e.env)) if (k in vars) text = setEnvLine(text, k, v);
    writeFileSync(p, text);
  }

  // 3) pasos: crear BD → instalar → migrar → índice de código. Cortan en el primer error.
  const env = { ...process.env, ...e.env };
  const vars = { db: e.db ?? '', slot: e.slot, port: e.port, feature: e.feature, repo };
  const steps = [];
  if (e.db && cfg.db.create) steps.push(['crear BD', fill(cfg.db.create, vars)]);
  if (cfg.install) steps.push(['instalar', cfg.install]);
  if (e.db && cfg.db.migrate) steps.push(['migrar', fill(cfg.db.migrate, vars)]);
  if (cfg.codegraph) steps.push(['codegraph', 'codegraph init']);
  e.steps = e.steps ?? {};
  for (const [name, command] of steps) {
    if (e.steps[name] === 'ok') continue; // re-correr setup no repite lo hecho (crear la BD dos veces falla)
    const r = sh(command, e.path, env);
    e.steps[name] = r.ok ? 'ok' : 'falló';
    if (!r.ok) { errors.push(`paso "${name}" falló: ${command}\n${r.out}`); break; }
  }

  e.dbReady = cfg.db.env.length === 0 || (
    cfg.db.env.every((k) => e.env[k]) && (!cfg.db.create || e.steps['crear BD'] === 'ok') && (!cfg.db.migrate || e.steps['migrar'] === 'ok')
  );
  e.ready = errors.length === 0;
  e.warnings = warnings;
  return { warnings, errors };
}

function report(e, { warnings, errors }) {
  console.log(`\n${e.ready ? '✅' : '⚠️ '} worktree "${e.feature}" — slot ${e.slot}`);
  console.log(`   carpeta: ${e.path}`);
  console.log(`   rama:    ${e.branch}`);
  console.log(`   puerto:  ${e.port}${e.db ? `   BD: ${e.db}${e.dbReady ? '' : ' (NO lista)'}` : ''}`);
  for (const w of warnings) console.log(`   ⚠ ${w}`);
  for (const x of errors) console.log(`   ✖ ${x}`);
  console.log('   Servidores y comandos con el puerto/BD del slot: node .cursor/scripts/sdd/wt.mjs exec -- <comando>');
}

// ---------- new ----------
function conflictsWith(P, cfg, reg, paths, claimsHot, self = null) {
  const out = [];
  for (const e of Object.values(reg.entries)) {
    if (e.feature === self) continue;
    for (const a of paths) for (const b of e.paths ?? []) if (globsOverlap(a, b)) out.push(`${e.feature}: ${a} se pisa con ${b}`);
    const theirs = changedOnBranch(P.mainRoot, cfg.main, e.branch);
    for (const f of theirs) if (matchAny(f, paths)) out.push(`${e.feature} ya cambió ${f}`);
    if (claimsHot && (e.hotspots || theirs.some((f) => matchAny(f, cfg.hotspots))))
      out.push(`${e.feature} ya tiene los archivos calientes (${cfg.hotspots.join(', ')})`);
    if (!e.paths?.length && e.status !== 'creando') out.push(`${e.feature} no declaró paths (abierto desde Cursor): declaralos con wt paths ${e.feature} --paths "..."`);
  }
  return [...new Set(out)];
}

function parsePaths() {
  const paths = (opt('--paths') ?? '').split(',').map(normGlob).filter(Boolean);
  if (!paths.length) die(2, '✖ Falta --paths "<glob>,<glob>": los archivos que la feature va a tocar (el "Paths:" de su documento ODD).');
  const broad = paths.filter(tooBroad);
  if (broad.length) die(2, `✖ Paths demasiado amplios: ${broad.join(', ')}. Con comodines hacen falta ≥2 segmentos literales (ej. src/features/wallet/**).`);
  return paths;
}

function cmdNew() {
  const feature = argv[1];
  const P = repoPaths();
  const cfg = loadConfig(P.mainRoot);
  const cita = opt('--dev-dijo');
  const forzar = opt('--forzar');

  if (!feature || !/^[a-z0-9][a-z0-9-]{1,60}$/.test(feature))
    die(2, '✖ Nombre de feature inválido. Usá minúsculas, números y guiones (es el mismo nombre de odd/tasks/<feature>.md).');
  if (!citaOk(cita))
    die(2, '✖ Falta la autorización del dev: --dev-dijo "<sus palabras textuales>".',
      '  El agente nunca abre un worktree por su cuenta (rules/git-espacio.mdc).');
  const paths = parsePaths();
  if (cfg.db.env.length && !cfg.db.create)
    die(2, '✖ Aislamiento de BD sin configurar: .cursor/sdd.worktrees.json → db.create (y db.drop) están vacíos.',
      '  Sin eso, los tests de este slot pegarían contra la BD de los otros. Completá los comandos (ver "_ejemplo").');

  // main al día: el worktree nace de main y main no puede estar atrasado (fuera del candado: es red)
  const main = cfg.main;
  if (tryGit(P.mainRoot, 'remote', 'get-url', 'origin')) {
    if (spawnSync('git', ['fetch', '-q', 'origin', main], { cwd: P.mainRoot, timeout: 30000 }).status !== 0)
      console.warn('⚠ No pude hacer fetch de origin; sigo con el main local.');
    const behind = tryGit(P.mainRoot, 'rev-list', '--count', `${main}..origin/${main}`);
    if (behind && Number(behind) > 0)
      die(2, `✖ ${main} está ${behind} commit(s) atrás de origin/${main}. En el repo principal: git checkout ${main} && git pull --ff-only`);
  }

  const branch = cfg.branchPrefix + feature;
  const claimsHot = flag('--hotspots') || paths.some((p) => cfg.hotspots.some((h) => globsOverlap(p, h)));
  // Reserva bajo candado: dos agentes a la vez nunca toman el mismo slot ni el mismo nombre.
  const e = withLock(P.commonDir, () => {
    const reg = loadRegistry(P.commonDir);
    if (reg.entries[feature]) die(2, `✖ Ya hay un worktree "${feature}" (slot ${reg.entries[feature].slot}). Un nombre = una feature.`);
    if (branchExists(P.mainRoot, branch)) die(2, `✖ La rama ${branch} ya existe. Retomala en el repo principal o cerrala antes.`);
    const active = Object.values(reg.entries);
    if (active.length >= cfg.max)
      die(3, `✖ Tope alcanzado: ${active.length}/${cfg.max} worktrees vivos (${active.map((x) => x.feature).join(', ')}).`,
        '  Cerrá uno con: node .cursor/scripts/sdd/wt.mjs done <feature>   — o esperá en fila.');
    const conflicts = conflictsWith(P, cfg, reg, paths, claimsHot);
    if (conflicts.length && !citaOk(forzar))
      die(3, '✖ Choque con una feature abierta — esta va en fila (o en el mismo árbol, después):',
        ...conflicts.map((c) => '   · ' + c),
        '  Solo el dev puede forzarlo: --forzar "<sus palabras>" (queda en el log de bypass de la feature).');
    const used = new Set(active.map((x) => x.slot));
    const slot = Array.from({ length: cfg.max }, (_, i) => i + 1).find((n) => !used.has(n));
    const path = resolve(P.mainRoot, fill(cfg.dir, { repo: basename(P.mainRoot) }), feature);
    if (existsSync(path)) die(2, `✖ Ya existe la carpeta ${path} (resto de otra corrida). Revisala y borrala a mano.`);
    const entry = {
      feature, slot, path, branch, paths, hotspots: claimsHot, origin: 'wt new', status: 'creando',
      cita: `dev dijo: "${cita.trim()}"`, forzado: citaOk(forzar) ? `dev dijo: "${forzar.trim()}"` : undefined,
      conflictosForzados: citaOk(forzar) ? conflicts : undefined, createdAt: now(),
    };
    reg.entries[feature] = entry;
    saveRegistry(P.commonDir, reg);
    return entry;
  });

  e.base = tryGit(P.mainRoot, 'rev-parse', main); // para distinguir 'mergeada' de 'todavía sin commits'
  mkdirSync(dirname(e.path), { recursive: true });
  const add = spawnSync('git', ['worktree', 'add', '-q', '-b', branch, e.path, main], { cwd: P.mainRoot, encoding: 'utf8' });
  if (add.status !== 0) {
    withLock(P.commonDir, () => { const reg = loadRegistry(P.commonDir); delete reg.entries[feature]; saveRegistry(P.commonDir, reg); });
    die(1, '✖ git worktree add falló:', add.stderr.trim());
  }
  const res = provision(P, cfg, e);
  e.status = 'activo';
  withLock(P.commonDir, () => { const reg = loadRegistry(P.commonDir); reg.entries[feature] = e; saveRegistry(P.commonDir, reg); });
  wtLog(P.commonDir, `new feature=${feature} slot=${e.slot} path=${e.path} ${e.cita}`);
  if (e.forzado) {
    bypassLog(e.path, `worktree FORZADO feature=${feature} slot=${e.slot} ${e.forzado} choques: ${e.conflictosForzados.join(' | ')}`);
    res.warnings.push('choque forzado anotado en odd/tasks/_bypass.log de ESTE worktree: stagealo con la primera unidad');
  }
  report(e, res);
  if (!e.ready) die(1, '\n  El worktree quedó creado pero no listo. Arreglá el paso y corré: (en el worktree) node .cursor/scripts/sdd/wt.mjs setup',
    '  o descartalo: node .cursor/scripts/sdd/wt.mjs done ' + feature + ' --descartar --dev-dijo "<palabras>"');
}

// ---------- paths (declarar o corregir los paths de una feature abierta) ----------
function cmdPaths() {
  const feature = argv[1];
  const P = repoPaths();
  const cfg = loadConfig(P.mainRoot);
  const paths = parsePaths();
  const conflicts = withLock(P.commonDir, () => {
    const reg = loadRegistry(P.commonDir);
    const e = reg.entries[feature];
    if (!e) die(2, `✖ No hay worktree registrado "${feature}".`);
    e.paths = paths;
    e.hotspots = e.hotspots || flag('--hotspots') || paths.some((p) => cfg.hotspots.some((h) => globsOverlap(p, h)));
    saveRegistry(P.commonDir, reg);
    return conflictsWith(P, cfg, reg, paths, e.hotspots, feature);
  });
  console.log(`✅ ${feature}: paths = ${paths.join(', ')}`);
  if (conflicts.length) {
    console.log('⚠ Ya choca con otra feature abierta (las dos siguen; mergeá una y rebaseá la otra antes de seguir):');
    for (const c of conflicts) console.log('   · ' + c);
    process.exit(3);
  }
}

// ---------- setup (Cursor lo llama al crear un worktree; también re-aprovisiona uno del kit) ----------
function cmdSetup() {
  const P = repoPaths();
  if (!P.linked) { console.log('· wt setup: esto es el repo principal; nada que hacer.'); return; }
  const cfg = loadConfig(P.mainRoot);
  const e = withLock(P.commonDir, () => {
    const reg = loadRegistry(P.commonDir);
    const found = entryForPath(reg, P.top);
    if (found) return found;
    const head = tryGit(P.top, 'rev-parse', '--abbrev-ref', 'HEAD');
    const branch = head && head !== 'HEAD' ? head : null;
    const feature = (branch ?? basename(P.top)).replace(cfg.branchPrefix, '').toLowerCase().replace(/[^a-z0-9-]+/g, '-').slice(0, 60);
    const used = new Set(Object.values(reg.entries).map((x) => x.slot));
    const slot = Array.from({ length: cfg.max }, (_, i) => i + 1).find((n) => !used.has(n));
    if (!slot) die(1, `✖ Tope de ${cfg.max} worktrees alcanzado: este no tiene slot (sin puerto/BD propios).`,
      '  El recibo se va a negar a correr acá. Cerrá uno con wt done y volvé a correr: node .cursor/scripts/sdd/wt.mjs setup');
    if (reg.entries[feature]) die(1, `✖ Ya hay otra feature registrada como "${feature}". Renombrá la rama.`);
    const entry = {
      feature, slot, path: P.top, branch: branch ?? `(HEAD suelto en ${basename(P.top)})`, paths: [], hotspots: false,
      origin: 'cursor-ui', status: 'activo', cita: 'creado desde la UI de Cursor (/worktree, Agents Window o /best-of-n)', createdAt: now(),
    };
    reg.entries[feature] = entry;
    saveRegistry(P.commonDir, reg);
    wtLog(P.commonDir, `setup cursor-ui feature=${feature} slot=${slot} path=${P.top}`);
    return entry;
  });
  if (cfg.db.env.length && !cfg.db.create) console.warn('⚠ db.create vacío en sdd.worktrees.json: este slot NO tiene BD propia.');
  const res = provision(P, cfg, e);
  withLock(P.commonDir, () => { const reg = loadRegistry(P.commonDir); if (reg.entries[e.feature]) { reg.entries[e.feature] = e; saveRegistry(P.commonDir, reg); } });
  report(e, res);
  if (e.origin === 'cursor-ui' && !e.paths?.length)
    console.log(`   ⚠ Sin paths declarados: hasta que corras wt paths ${e.feature} --paths "...", ningún wt new puede descartar un choque con este.`);
  if (!e.ready) process.exit(1);
}

// ---------- status ----------
function cmdStatus() {
  const P = repoPaths();
  const cfg = loadConfig(P.mainRoot);
  const reg = loadRegistry(P.commonDir);
  const main = cfg.main;
  const entries = Object.values(reg.entries).sort((a, b) => a.slot - b.slot);
  const problems = [];
  console.log(`Worktrees del kit: ${entries.length}/${cfg.max}`);
  const touched = new Map();
  for (const e of entries) {
    const exists = existsSync(e.path);
    const dirty = exists && (tryGit(e.path, 'status', '--porcelain') ?? '') !== '';
    const tip = tryGit(P.mainRoot, 'rev-parse', e.branch);
    const fresh = !tip || (e.base && tip === e.base); // recién abierta: nada propio todavía
    const merged = !fresh && branchExists(P.mainRoot, e.branch) && isMerged(P.mainRoot, e.branch, main);
    const last = Number(tryGit(P.mainRoot, 'log', '-1', '--format=%ct', e.branch) ?? 0) * 1000;
    const days = last ? Math.floor((Date.now() - last) / 86400000) : null;
    const flags = [
      !exists && 'CARPETA BORRADA (wt gc)',
      dirty && 'cambios sin commitear',
      fresh && 'sin commits propios todavía',
      merged && 'ya mergeada → wt done',
      e.status === 'creando' && 'creación a medias (si no hay un wt new corriendo: wt done --descartar)',
      !e.ready && e.status !== 'creando' && 'no lista',
      e.db && !e.dbReady && 'BD no lista',
      e.origin === 'cursor-ui' && 'sin paths declarados',
      days !== null && days >= cfg.staleDays && !merged && `quieta hace ${days} días`,
    ].filter(Boolean);
    console.log(`  [${e.slot}] ${e.feature.padEnd(24)} puerto ${e.port ?? '-'}  ${e.db ?? ''}  ${flags.length ? '⚠ ' + flags.join(' · ') : 'ok'}`);
    if (!exists || merged || (days !== null && days >= cfg.staleDays && !merged)) problems.push(e.feature);
    for (const f of changedOnBranch(P.mainRoot, main, e.branch)) touched.set(f, [...(touched.get(f) ?? []), e.feature]);
  }
  const clash = [...touched].filter(([, fs]) => fs.length > 1);
  if (clash.length) {
    console.log('\n⚠ Archivos cambiados en más de una feature (choque al mergear):');
    for (const [f, fs] of clash) console.log(`   ${f}  ← ${fs.join(', ')}`);
    problems.push('choques');
  }
  // lo que git conoce y el kit no
  const listed = (tryGit(P.mainRoot, 'worktree', 'list', '--porcelain') ?? '').split('\n')
    .filter((l) => l.startsWith('worktree ')).map((l) => l.slice(9)).filter((p) => resolve(p) !== resolve(P.mainRoot));
  const orphans = listed.filter((p) => !entryForPath(reg, p));
  if (orphans.length) {
    console.log('\n⚠ Worktrees que el kit no registró (a mano o Cursor sin setup):');
    for (const p of orphans) console.log(`   ${p}   → si sirve: entrá y corré wt setup; si no: git worktree remove "${p}"`);
    problems.push('huérfanos');
  }
  const checkedOut = new Set((tryGit(P.mainRoot, 'worktree', 'list', '--porcelain') ?? '').split('\n')
    .filter((l) => l.startsWith('branch refs/heads/')).map((l) => l.slice(18)));
  const branches = (tryGit(P.mainRoot, 'for-each-ref', '--format=%(refname:short)', `refs/heads/${cfg.branchPrefix}`) ?? '')
    .split('\n').filter(Boolean).filter((b) => !Object.values(reg.entries).some((e) => e.branch === b));
  const mergedLeft = branches.filter((b) => !checkedOut.has(b) && isMerged(P.mainRoot, b, main));
  const abandoned = branches.filter((b) => !checkedOut.has(b) && !isMerged(P.mainRoot, b, main));
  if (mergedLeft.length) { console.log(`\n· Ramas ya mergeadas sin borrar (wt gc las borra): ${mergedLeft.join(', ')}`); problems.push('ramas'); }
  if (abandoned.length) {
    console.log(`\n⚠ Ramas SIN mergear y sin worktree — decide el dev (retomar o borrar con git branch -D): ${abandoned.join(', ')}`);
    problems.push('abandonadas');
  }
  if (!problems.length) console.log('\n✅ Nada colgado.');
  if (flag('--check') && problems.length) process.exit(1);
}

// ---------- done ----------
function cmdDone() {
  const feature = argv[1];
  const P = repoPaths();
  const cfg = loadConfig(P.mainRoot);
  const descartar = flag('--descartar');
  const cita = opt('--dev-dijo');
  withLock(P.commonDir, () => {
    const reg = loadRegistry(P.commonDir);
    const e = reg.entries[feature];
    if (!e) die(2, `✖ No hay worktree registrado "${feature}". Ver: node .cursor/scripts/sdd/wt.mjs status`);
    if (P.linked && resolve(P.top) === resolve(e.path)) die(2, '✖ Corré done desde el repo principal, no desde el worktree que vas a borrar.');
    if (descartar && !citaOk(cita)) die(2, '✖ --descartar borra trabajo: exige --dev-dijo "<palabras textuales del dev>".');
    const exists = existsSync(e.path);
    if (exists && (tryGit(e.path, 'status', '--porcelain') ?? '') !== '' && !descartar)
      die(2, `✖ ${e.path} tiene cambios sin commitear. Commitealos (o descartá con --descartar --dev-dijo "...").`);
    const hasBranch = branchExists(P.mainRoot, e.branch);
    const merged = hasBranch && isMerged(P.mainRoot, e.branch, cfg.main);
    if (hasBranch && !merged && !descartar)
      die(2, `✖ ${e.branch} no está mergeada en ${cfg.main}. done borra solo lo mergeado.`,
        `  Para tirar ese trabajo: wt done ${feature} --descartar --dev-dijo "<palabras del dev>"`);

    const steps = [];
    if (e.db && cfg.db.drop) {
      const r = sh(fill(cfg.db.drop, { db: e.db, slot: e.slot, feature, repo: basename(P.mainRoot) }), P.mainRoot, process.env);
      steps.push(r.ok ? `BD ${e.db} borrada` : `⚠ no pude borrar la BD ${e.db}: ${r.out}`);
    }
    if (exists) {
      const rm = spawnSync('git', ['worktree', 'remove', ...(descartar ? ['--force'] : []), e.path], { cwd: P.mainRoot, encoding: 'utf8' });
      if (rm.status !== 0) die(1, `✖ git worktree remove falló: ${rm.stderr.trim()}`);
      steps.push('carpeta borrada');
    }
    spawnSync('git', ['worktree', 'prune'], { cwd: P.mainRoot });
    if (hasBranch) {
      // Ya verificamos "mergeada en main" (o descarte autorizado): -D no depende de en qué rama esté parado el repo principal.
      const br = spawnSync('git', ['branch', '-D', e.branch], { cwd: P.mainRoot, encoding: 'utf8' });
      steps.push(br.status === 0 ? `rama ${e.branch} borrada` : `⚠ rama ${e.branch} quedó: ${br.stderr.trim()}`);
    }
    delete reg.entries[feature];
    saveRegistry(P.commonDir, reg);
    wtLog(P.commonDir, `done feature=${feature} slot=${e.slot}${descartar ? ` DESCARTADO dev dijo: "${cita.trim()}"` : ''}`);
    if (descartar) bypassLog(P.mainRoot, `worktree DESCARTADO feature=${feature} rama=${e.branch} dev dijo: "${cita.trim()}"`);
    console.log(`✅ ${feature} cerrada (slot ${e.slot} libre): ${steps.join(' · ')}`);
    console.log('   Engram: el resumen de la sesión (mem_session_summary) y el espejo odd/' + feature + '/tasks tienen que estar al día ANTES de esto.');
  });
}

// ---------- gc ----------
function cmdGc() {
  const P = repoPaths();
  const cfg = loadConfig(P.mainRoot);
  const out = withLock(P.commonDir, () => {
    const reg = loadRegistry(P.commonDir);
    const done = [];
    for (const e of Object.values(reg.entries)) {
      if (existsSync(e.path) || e.status === 'creando') continue;
      if (e.db && cfg.db.drop) sh(fill(cfg.db.drop, { db: e.db, slot: e.slot, feature: e.feature, repo: basename(P.mainRoot) }), P.mainRoot, process.env);
      delete reg.entries[e.feature];
      done.push(`slot ${e.slot} (${e.feature}) liberado: su carpeta ya no existía; la rama ${e.branch} queda`);
    }
    saveRegistry(P.commonDir, reg);
    spawnSync('git', ['worktree', 'prune'], { cwd: P.mainRoot });
    const checkedOut = new Set((tryGit(P.mainRoot, 'worktree', 'list', '--porcelain') ?? '').split('\n')
      .filter((l) => l.startsWith('branch refs/heads/')).map((l) => l.slice(18)));
    const branches = (tryGit(P.mainRoot, 'for-each-ref', '--format=%(refname:short)', `refs/heads/${cfg.branchPrefix}`) ?? '').split('\n').filter(Boolean);
    for (const b of branches) {
      if (checkedOut.has(b) || Object.values(reg.entries).some((e) => e.branch === b) || !isMerged(P.mainRoot, b, cfg.main)) continue;
      if (spawnSync('git', ['branch', '-D', b], { cwd: P.mainRoot }).status === 0) done.push(`rama mergeada ${b} borrada`);
    }
    if (done.length) wtLog(P.commonDir, `gc: ${done.join(' | ')}`);
    return done;
  });
  console.log(out.length ? '✅ gc:\n   ' + out.join('\n   ') : '✅ gc: nada que limpiar.');
  console.log('   (gc nunca borra ramas sin mergear: wt status las lista para que decida el dev)');
}

// ---------- env / exec ----------
function slotEnv() {
  const P = repoPaths();
  if (!P.linked) return {};
  const e = entryForPath(loadRegistry(P.commonDir), P.top);
  if (!e) die(2, '✖ Este worktree no está registrado en el kit (wt setup).');
  return e.env ?? {};
}

try {
switch (cmd) {
  case 'new': cmdNew(); break;
  case 'setup': cmdSetup(); break;
  case 'status': cmdStatus(); break;
  case 'done': cmdDone(); break;
  case 'gc': cmdGc(); break;
  case 'paths': cmdPaths(); break;
  case 'env': for (const [k, v] of Object.entries(slotEnv())) console.log(`${k}=${v}`); break;
  case 'exec': {
    const i = argv.indexOf('--');
    const rest = i >= 0 ? argv.slice(i + 1) : argv.slice(1);
    if (!rest.length) die(2, 'uso: wt.mjs exec -- <comando…>');
    const r = spawnSync(rest.join(' '), { shell: true, stdio: 'inherit', env: { ...process.env, ...slotEnv() } });
    process.exit(r.status ?? 1);
  }
  default:
    die(2, 'uso: wt.mjs <new|status|paths|done|gc|setup|env|exec> … (ver cabecera del archivo)');
}
} catch (err) {
  if (!(err instanceof Exit)) throw err;
  for (const l of err.lines) console.error(l);
  process.exit(err.code);
}
