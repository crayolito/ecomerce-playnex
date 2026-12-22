// Protege la skill `database`: activación, presupuesto, rutas y que ninguna regla se pierda al editarla.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const CURSOR = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const DIR = join(CURSOR, 'skills/database');
const REFS = ['esquema', 'migraciones', 'queries', 'verificacion'];
const leer = (f) => readFileSync(join(DIR, f), 'utf8').replace(/\r/g, '');
const [, cabecera, cuerpo] = leer('SKILL.md').match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);

// Regla → archivo donde tiene que estar. Si movés una regla, cambiá el archivo acá; no borres la fila.
const REGLAS = {
  'SKILL.md': ['INDICE.md', 'Nunca el dump completo', 'NO asumas nada', 'dump local y confirmación', 'expand → migrar → contract',
    'NO acopladas al arranque', 'idempotente', 'reversa', 'N+1', 'operación atómica', 'I/O externo', 'constraint'],
  'references/esquema.md': ['schema-index.mjs', 'LA fuente de verdad', 'no elijas motor', 'dbmate dump', 'divergen', 'topology.md', 'no asume'],
  'references/migraciones.md': ['se CITA la evidencia', 'Trampa ORM', 'IF NOT EXISTS', 'Baseline primero', 'paso de deploy separado',
    'riesgo ALTO', 'TODAS las migraciones', 'nunca un ALTER a mano', 'EXPAND:', 'CONTRACT:', 'NOT NULL sin default',
    'CREATE INDEX CONCURRENTLY', 'en lotes', 'consumidores ocultos', 'declara su reversa', 'Barrer las otras migraciones', 'tras el ROLLBACK', 'dump local'],
  'references/queries.md': ['N+1', 'incluidas las FK', 'solo las columnas necesarias', 'Paginar en la QUERY', 'constraint en la BD',
    'Unit of Work', 'TOCTOU', 'nunca I/O externo'],
  'references/verificacion.md': ['evidencia en `schema/`', 'idempotente', 'NO acopladas al boot', 'expand-contract', 'backfills en lotes',
    'Cero N+1', 'nombres reales', 'test de presupuesto', 'topology.md'],
};

test('database: descripción con Trigger, en una línea y de hasta 250 caracteres', () => {
  const d = cabecera.match(/^description: "(.*)"$/m)?.[1] ?? '';
  assert.match(d, /^Trigger: /);
  assert.ok(d.length <= 250, `${d.length} caracteres`);
  for (const s of ['migraciones', 'esquema', 'entities', 'queries', 'repositories', 'deploy']) assert.ok(d.includes(s), `falta la señal "${s}"`);
});

test('database: el cuerpo de SKILL.md respeta el presupuesto (~1000 tokens)', () => {
  const tokens = Math.round(cuerpo.length / 3.8);
  assert.ok(tokens <= 1000, `~${tokens} tokens: mové detalle a references/, no lo borres`);
});

test('database: SKILL.md deriva a cada referencia y las rutas existen', () => {
  for (const r of REFS) assert.ok(cuerpo.includes(`references/${r}.md`), `SKILL.md no deriva a ${r}.md`);
  for (const f of ['SKILL.md', ...REFS.map((r) => `references/${r}.md`)]) {
    for (const [, p] of leer(f).matchAll(/`(\.cursor\/[\w./-]+\.(?:md|mdc|mjs))`/g)) assert.ok(existsSync(join(CURSOR, '..', p)), `${f} → ${p}`);
    for (const [, p] of leer(f).matchAll(/`(references\/[\w-]+\.md)`/g)) assert.ok(existsSync(join(DIR, p)), `${f} → ${p}`);
  }
});

test('database: ninguna regla se perdió', () => {
  for (const [f, reglas] of Object.entries(REGLAS)) {
    const t = leer(f);
    for (const r of reglas) assert.ok(t.includes(r), `${f}: falta "${r}"`);
  }
});

test('database: verificacion y auditor apuntan al checklist', () => {
  assert.ok(readFileSync(join(CURSOR, 'skills/verificacion/SKILL.md'), 'utf8').includes('references/backend-datos.md'));
  assert.ok(readFileSync(join(CURSOR, 'skills/verificacion/references/backend-datos.md'), 'utf8').includes('.cursor/skills/database/references/verificacion.md'));
  const auditor = readFileSync(join(CURSOR, 'agents/auditor.md'), 'utf8');
  for (const r of ['verificacion.md', 'migraciones.md', 'queries.md']) assert.ok(auditor.includes(r), r);
});
