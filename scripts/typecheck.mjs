#!/usr/bin/env node
/**
 * H2 — typecheck reproducible en worktree fresco: `next typegen` (con fallback
 * de NEXT_PUBLIC_APP_URL solo para ese subproceso) y luego `tsc --noEmit`.
 */
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const DEFAULT_TYPEGEN_APP_URL = "https://playnexstore.com";

/**
 * El fallback solo completa cuando la variable falta o está vacía; si viene un
 * valor definido (aunque sea inválido/loopback) se respeta tal cual.
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {NodeJS.ProcessEnv}
 */
export function buildTypegenEnv(env = process.env) {
  const current = env.NEXT_PUBLIC_APP_URL ?? "";
  if (current.trim() !== "") return { ...env };
  return { ...env, NEXT_PUBLIC_APP_URL: DEFAULT_TYPEGEN_APP_URL };
}

/**
 * Ejecuta binarios locales sin red ni npx.
 * @param {string} root
 * @param {NodeJS.ProcessEnv} env
 * @param {string} [baseEnv]
 */
export function runTypecheck(root, env = process.env, baseEnv = process.env) {
  const nextBin = join(root, "node_modules", "next", "dist", "bin", "next");
  const tscBin = join(root, "node_modules", "typescript", "bin", "tsc");
  for (const [label, bin] of [
    ["next", nextBin],
    ["typescript", tscBin],
  ]) {
    if (!existsSync(bin)) {
      console.error(
        `✖ typecheck: falta ${label} en ${bin}. Instalá dependencias con \`npm ci\`.`,
      );
      return 1;
    }
  }

  const typegen = spawnSync(process.execPath, [nextBin, "typegen"], {
    cwd: root,
    env: buildTypegenEnv(env),
    stdio: "inherit",
    shell: false,
  });
  if (typegen.status !== 0) return typegen.status ?? 1;

  const tsc = spawnSync(process.execPath, [tscBin, "--noEmit"], {
    cwd: root,
    env: baseEnv,
    stdio: "inherit",
    shell: false,
  });
  return tsc.status ?? 1;
}

function main() {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  process.exit(runTypecheck(root));
}

const isDirect =
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirect) {
  main();
}
