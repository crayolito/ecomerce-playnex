#!/usr/bin/env node
// Agrega a .cursorignore (raíz del repo) los archivos grandes que el agente nunca necesita leer enteros.
// Idempotente: solo agrega lo que falta y nunca borra líneas tuyas. Lo llama setup.sh.
// Lo ignorado por git ya queda fuera de Cursor; esto cubre lo VERSIONADO (lockfiles) y lo generado.
// Ojo: .cursorignore no frena a la terminal ni a los MCP → la constitución prohíbe leerlos con cat/type.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const PATRONES = [
  'package-lock.json', 'pnpm-lock.yaml', 'yarn.lock', 'bun.lockb', 'bun.lock',
  '/.next/', '/dist/', '/build/', '/out/', '/coverage/', '/.turbo/', '/.vercel/',
  '/playwright-report/', '/test-results/', '/.sdd/',
  '*.min.js', '*.min.css', '*.map',
];
const CABECERA = '# Kit .cursor: archivos grandes o generados (para versiones de dependencias: npm ls <paquete>)';

export function aplicar(root) {
  const p = join(root, '.cursorignore');
  const actual = existsSync(p) ? readFileSync(p, 'utf8') : '';
  const tiene = new Set(actual.split('\n').map((l) => l.trim()));
  const faltan = PATRONES.filter((x) => !tiene.has(x));
  if (!faltan.length) return [];
  const bloque = (tiene.has(CABECERA) ? '' : `\n${CABECERA}\n`) + faltan.join('\n') + '\n';
  writeFileSync(p, (actual && !actual.endsWith('\n') ? actual + '\n' : actual) + bloque);
  return faltan;
}

if (process.argv[1] && process.argv[1].endsWith('cursorignore.mjs')) {
  const faltan = aplicar(process.cwd());
  console.log(faltan.length ? `✓ .cursorignore: agregados ${faltan.length} patrones` : '✓ .cursorignore ya estaba completo');
}
