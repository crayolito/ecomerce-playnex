// sync-kit no arrastra datos de un proyecto (esquema, topología, scripts de su infra) a otro.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, cpSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

test('fuente = otro proyecto: sus locales no viajan al destino', () => {
  const base = mkdtempSync(join(tmpdir(), 'sync-'));
  const src = join(base, 'proyA', '.cursor'); const dst = join(base, 'proyB', '.cursor');
  for (const d of [src, dst]) mkdirSync(join(d, 'rules'), { recursive: true });
  mkdirSync(join(src, 'skills', 'database', 'schema'), { recursive: true });
  writeFileSync(join(src, 'rules', 'x.mdc'), 'regla\n');
  writeFileSync(join(src, 'skills', 'database', 'schema', 'schema.sql'), 'CREATE TABLE secreto_a();\n');
  writeFileSync(join(src, 'kit.manifest.json'), JSON.stringify({ local: ['skills/database/schema/'] }));
  writeFileSync(join(dst, 'kit.manifest.json'), JSON.stringify({ local: [] }));
  cpSync(join(here, '..', 'sync-kit.mjs'), join(dst, 'scripts', 'sync-kit.mjs'));
  const r = spawnSync('node', [join(dst, 'scripts', 'sync-kit.mjs'), src], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(existsSync(join(dst, 'rules', 'x.mdc')));
  assert.ok(!existsSync(join(dst, 'skills', 'database', 'schema', 'schema.sql')));
  rmSync(base, { recursive: true, force: true });
});
