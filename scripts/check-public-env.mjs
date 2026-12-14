#!/usr/bin/env node
/**
 * Guard de CI/deploy: `NEXT_PUBLIC_APP_URL` tiene que existir, ser absoluta y no
 * ser loopback antes de buildear. Reusa `assertPublicAppUrl` (fuente única con
 * `next.config.ts`) y fuerza semántica de producción, porque el chequeo corre en
 * el pipeline donde `NODE_ENV` puede no estar exportado.
 *
 * Exit 0 = la variable sirve; exit 1 = falta o es inválida (mensaje accionable,
 * sin volcar el entorno). No imprime valores de otras variables.
 *
 * Node ≥ 22.18 (o 23.6+): importa el módulo TS con el stripping nativo.
 */
import { assertPublicAppUrl } from "../src/lib/email/app-url.ts";

try {
  assertPublicAppUrl(
    { ...process.env, NODE_ENV: "production" },
    { mode: "build" },
  );
  console.log("check-public-env: OK — NEXT_PUBLIC_APP_URL definida y válida.");
} catch (error) {
  console.error(
    `check-public-env: ${error instanceof Error ? error.message : String(error)}`,
  );
  process.exit(1);
}
