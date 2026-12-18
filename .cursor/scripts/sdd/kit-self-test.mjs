#!/usr/bin/env node
// Gate `sdd-self-test` del recibo: corre los tests del kit SOLO si lo que se va a commitear toca `.cursor/`.
// Los tests del kit prueban el kit, no el producto: si el kit no cambió, su resultado es el mismo
// que la última vez que pasaron (en el commit que sí lo tocó). Saltarlos ahí no pierde nada.
// Se corren siempre: sin HEAD (primer commit), si git falla, o con SDD_KIT_TEST=always.
import { spawnSync } from 'node:child_process';

const CMD = process.env.SDD_KIT_TEST_CMD || 'node --test .cursor/scripts/sdd/*.test.mjs';

function cambiosStageados() {
  if (process.env.SDD_KIT_TEST === 'always') return null;
  const head = spawnSync('git', ['rev-parse', '--verify', '-q', 'HEAD'], { encoding: 'utf8' });
  if (head.status !== 0) return null;
  // --no-renames: un archivo movido FUERA de .cursor/ aparece como borrado en .cursor/ y dispara los tests.
  const r = spawnSync('git', ['diff', '--cached', '--name-only', '--no-renames', 'HEAD'], { encoding: 'utf8' });
  if (r.status !== 0) return null;
  return r.stdout.split('\n').map((s) => s.trim()).filter(Boolean);
}

const archivos = cambiosStageados();
const tocaKit = archivos === null || archivos.some((f) => f.startsWith('.cursor/'));
if (!tocaKit) {
  console.log('sdd-self-test: el kit (.cursor/) no cambió en esta unidad → tests del kit saltados (SDD_KIT_TEST=always para forzarlos)');
  process.exit(0);
}
const r = spawnSync(CMD, { shell: true, stdio: 'inherit' });
process.exit(r.status ?? 1);
