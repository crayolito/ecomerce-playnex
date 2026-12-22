// Protege las skills propias del kit: descripción, presupuesto, rutas, tabla de activación, globs y reglas clave.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const CURSOR = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const SKILLS = join(CURSOR, 'skills');
const leer = (f) => readFileSync(join(CURSOR, f), 'utf8').replace(/\r/g, '');
// Tope en tokens aproximados (caracteres / 3.8). verificacion es más grande: recibo, seguridad y testing corren siempre.
const TOPE = { verificacion: 2550 };
const DE_GENTLEMAN = ['_shared', 'branch-pr', 'chained-pr', 'cognitive-doc-design', 'issue-creation', 'judgment-day', 'skill-improver', 'skill-registry', 'work-unit-commits'];
const PROPIAS = readdirSync(SKILLS, { withFileTypes: true }).filter((d) => d.isDirectory() && !DE_GENTLEMAN.includes(d.name)).map((d) => d.name);

// Regla → archivo donde tiene que estar. Si movés una regla, cambiá el archivo acá; no borres la fila.
const REGLAS = {
  'scripts/sdd/verify-receipt.mjs': ['Unidad verificada. Si el chat ya es largo'],
  'rules/gentle-ai.mdc': ['delegated subagent', 'read-only until answered', 'Track before the first write', 'observe RED', 'reproduce it before deciding', 'Never invent a pass', 'Resumable from the diff',
    'migrations, changing or deleting existing stored data', 'auth, permissions', 'Contracts others consume', 'Resumable but high risk', 'Concurrency', 'No test would catch', 'Risk line', 'Mapping trigger', 'Writer trigger', 'Parallel writers', 'Verification trigger',
    'do not count against it', 'Never commit unless', 'never piped to `tail`', 'destructive git operations', 'Never summarize, reorder or omit', 'always the user\'s decision'],
  'rules/odd-kit.mdc': ['sdd-gate.mjs approve', '--dev-dijo', 'npm run sdd:verify', 'Nunca sugieras `--no-verify`', 'Triage de contrato', 'constitution-codigo.mdc', '~100k tokens', 'Fullstack, por etapas', 'corto.mjs', 'tapan el exit code', 'nunca es correr menos pruebas', 'leé el log'],
  'rules/constitution.mdc': ['SOLO LECTURA', 'Anti-invención', 'PARÁ y avisá', 'Dump local primero', 'los logs del kit', 'aprobado ANTES de codear', 'IDOR/BOLA', 'TOCTOU'],
  'skills/_shared/odd/tarea-grande.md': ['Resume an interrupted feature', 'differential check', 'mktemp -d', 'ask-on-risk', 'mirror pending'],
  'skills/_shared/odd/delegacion.md': ['## Allowed edit surfaces', '## Skills to load before work', 'task-fingerprint', 'skill_resolution', 'Invariants'],
  'skills/_shared/odd/verificacion-delegada.md': ['Correction bounds', 'Verify handoff', 'Verification timing', 'check-only formatting'],
  'skills/_shared/odd/interaccion.md': ['COMPLETE choice envelope', 'Answer validation', 'exact-token authorization', 'branch-pr'],
  'skills/error-contract/SKILL.md': ['El `code` es el contrato', 'RFC 9457', 'BREAKING', 'Error tragado = prohibido', 'nunca sobre texto'],
  'skills/error-contract/references/servidor.md': ['application/problem+json', 'correlationId', 'UPPER_SNAKE_CASE', 'Transporte sin HTTP status', '422'],
  'skills/error-contract/references/cliente.md': ['nunca una vista en blanco', 'returnUrl', 'conserva lo escrito', 'Código de referencia', 'idempotente', 'bug de sincronización de contrato'],
  'skills/error-contract/references/verificacion.md': ['manejador/filtro global', 'catálogo central', 'Cero errores tragados'],
  'skills/frontend-reference/SKILL.md': ['siempre, NO opt-in', 'security.md', 'accessibility.md', 'obligatoria'],
  'skills/frontend-reference/references/design-language.md': ['Conformidad elevada', 'design-creation.md', 'PARÁ y avisá', 'Defaults prohibidos', 'Superficie de marca', '5 estados', 'Checklist antes de entregar'],
  'skills/frontend-reference/references/design-creation.md': ['cuatro decisiones', 'Menú de direcciones', 'Autocrítica obligatoria', 'design-language.md'],
  'skills/verificacion/SKILL.md': ['CONTRATO DE EVIDENCIA', 'RECIBO PRIMERO', 'IDOR', 'No se debilitaron', 'Segundo eje', 'Mutation testing', 'CARGA OBLIGATORIA', 'no se recargan los árboles', 'ANTES DE DAR EL VEREDICTO'],
  'skills/verificacion/references/frontend.md': ['Disparador por HECHO', 'Accesibilidad AA', 'Doble submit', 'cero literales', 'variant'],
  'skills/verificacion/references/backend-datos.md': ['Unit of Work', 'BD efímera real', 'cero URLs de prod/VPS', 'database/references/verificacion.md', 'NO rompió su contrato'],
  'skills/backend-reference/SKILL.md': ['security.md', 'data-safety.md', 'jobs-scheduling.md', 'NO es opt-in'],
  'skills/nextjs-reference/SKILL.md': ['Server Action = endpoint público', "import 'server-only'", 'onRequestError', 'rol-por-archivo.md'],
  'skills/mutation-testing/SKILL.md': ['módulo crítico tocado', 'mutantes vivos', 'OBLIGATORIO leer'],
  'skills/mutation-testing/references/strykerjs.md': ['incremental', 'npx stryker run'],
  'skills/anti-slop/SKILL.md': ['Bug enmascarado', 'git diff'],
  'skills/code-comments/SKILL.md': ['por qué', 'Test de decisión', 'Checklist final'],
  'skills/test-infra/SKILL.md': ['127.0.0.1', 'migraciones reales', 'huérfanos'],
};

for (const s of PROPIAS) {
  test(`skill ${s}: descripción, presupuesto y rutas`, () => {
    const [, cab, cuerpo] = leer(`skills/${s}/SKILL.md`).match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
    const d = cab.match(/^description: "(.*)"$/m)?.[1] ?? '';
    assert.match(d, /^Trigger: /);
    assert.ok(d.length <= 250, `descripción de ${d.length} caracteres`);
    assert.doesNotMatch(d, /\bSDD\b/, 'SDD ya no es el flujo');
    const tokens = Math.round(cuerpo.length / 3.8);
    assert.ok(tokens <= (TOPE[s] ?? 1100), `~${tokens} tokens: mové detalle a references/, no lo borres`);
    const dir = join(SKILLS, s, 'references');
    const refs = existsSync(dir) ? readdirSync(dir) : [];
    for (const r of refs) assert.ok(cuerpo.includes(r), `SKILL.md no deriva a references/${r}`);
    for (const f of ['SKILL.md', ...refs.map((r) => `references/${r}`)]) {
      const t = leer(`skills/${s}/${f}`);
      for (const [, p] of t.matchAll(/`\.cursor\/((?:skills|rules|agents)\/[\w./-]+\.(?:md|mdc))`/g)) assert.ok(existsSync(join(CURSOR, p)), `${f} → ${p}`);
      if (f === 'SKILL.md') for (const [, p] of t.matchAll(/`(references\/[\w-]+\.md)`/g)) assert.ok(existsSync(join(SKILLS, s, p)), `${f} → ${p}`);
    }
  });
}

test('odd-kit: cada skill propia tiene su fila y cada ruta de la tabla existe', () => {
  const t = leer('rules/odd-kit.mdc');
  const tabla = t.slice(t.indexOf('## Skills — solo ante la señal'), t.indexOf('**Documentación para el dev**'));
  for (const s of PROPIAS) assert.ok(tabla.includes(`${s}/SKILL.md`), `falta la fila de ${s}`);
  for (const [, p] of tabla.matchAll(/`([\w-]+\/[\w./-]+\.md)`/g)) assert.ok(existsSync(join(SKILLS, p)) || p.startsWith('schema/'), p);
});

test('frontend: las filas visuales llevan seguridad y accesibilidad', () => {
  const filas = leer('skills/frontend-reference/SKILL.md').split('\n').filter((l) => l.startsWith('|') && l.includes('css-responsive.md'));
  assert.ok(filas.length >= 2);
  for (const l of filas) assert.ok(l.includes('security.md') && l.includes('accessibility.md'), l);
});

test('frontend-layers: activa en UI y no en archivos de servidor', () => {
  const globs = leer('rules/frontend-layers.mdc').match(/^globs: (.*)$/m)[1].split(',');
  const re = globs.map((g) => new RegExp('^' + g.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*\*\//g, '(?:.*/)?').replace(/\*\*/g, '.*').replace(/(?<![.)])\*/g, '[^/]*') + '$'));
  const activa = (f) => re.some((r) => r.test(f));
  for (const f of ['src/features/cart/actions.ts', 'src/features/cart/data.ts', 'src/features/cart/use-cases.ts', 'src/app/api/orders/route.ts']) assert.ok(!activa(f), `no debería activar en ${f}`);
  for (const f of ['src/app/page.tsx', 'src/features/cart/components/item.tsx', 'src/features/cart/lib/use-cart.ts', 'src/hooks/use-x.ts', 'src/app/globals.css']) assert.ok(activa(f), `debería activar en ${f}`);
});

test('reglas siempre activas: respetan el presupuesto y el núcleo de ODD deriva a archivos que existen', () => {
  const activas = readdirSync(join(CURSOR, 'rules')).filter((f) => /^alwaysApply: true$/m.test(leer(`rules/${f}`)));
  const total = activas.reduce((s, f) => s + leer(`rules/${f}`).length, 0);
  assert.ok(leer('rules/gentle-ai.mdc').length <= 11000, 'gentle-ai.mdc volvió a ser la versión larga: ver _shared/ORIGEN.md');
  assert.ok(total <= 32000, `${total} caracteres siempre activos (~${Math.round(total / 3.8)} tokens) en ${activas.join(', ')}`);
  const nucleo = leer('rules/gentle-ai.mdc');
  for (const f of readdirSync(join(SKILLS, '_shared/odd'))) assert.ok(nucleo.includes(`.cursor/skills/_shared/odd/${f}`), f);
  for (const [, p] of nucleo.matchAll(/`\.cursor\/([\w./-]+\.md)`/g)) assert.ok(existsSync(join(CURSOR, p)), p);
});

test('skills: ninguna regla clave se perdió', () => {
  for (const [f, reglas] of Object.entries(REGLAS)) {
    const t = leer(f);
    for (const r of reglas) assert.ok(t.includes(r), `${f}: falta "${r}"`);
  }
});
