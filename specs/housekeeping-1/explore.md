# Explore — Housekeeping 1: build args, test de migración 0021 y README de schema

> Fase `sdd-explore` (solo lectura del código; única escritura: este archivo).
> Worktree: `/root/proyectos/playnex-housekeeping`, rama `ops/housekeeping-1`, base `origin/main` (`16a0956`).
> Fecha: 2026-12-14. Alcance acotado a tres ítems de mantenimiento: build arg de `Dockerfile`, test de migración 0021 y README del schema.

## Propiedades del cambio

- **Riesgo:** BAJO. Sin migraciones, sin cambios de contrato de API, sin lógica de negocio.
- **Flujos conectados:** build de producción (`next.config.ts` → `src/lib/email/app-url.ts`), test de integración de migraciones (`tests/acceso/google-migration-0021.test.ts`), documentación de ops y skill de database.
- **Reversibilidad:** total (diff de 4 archivos existentes + esta spec).
- **Constitución:** sin secretos nuevos; `NEXT_PUBLIC_APP_URL` no es secreto y se documenta solo por nombre; el build falla a propósito si falta en producción (fail-closed).

## Memoria previa consultada

- `mem_current_project` / `mem_search` no arrojaron decisiones contradictorias para estos 3 ítems.
- Nota operativa previa: no exportar `DATABASE_URL_TEST` manualmente; `pg-test-preflight` carga `reports/mutation/local-pg.env` (worktree dedicado `playnex_hk1_test` en `127.0.0.1:5433`).

## Blast radius (codegraph)

- `next.config.ts` invoca `assertPublicAppUrl(process.env, { mode: "build" })`; `src/lib/email/app-url.ts` lee `NEXT_PUBLIC_APP_URL` y rechaza ausencia/loopback en producción. `src/lib/account/links.ts` también lo lee. Es la única `NEXT_PUBLIC_*` leída en `src/` y `next.config.ts`.
- `Dockerfile` etapa `builder`: `ARG`/`ENV NEXT_PUBLIC_APP_URL` antes de `RUN npm run build`; sin valor por defecto.
- `tests/acceso/google-migration-0021.test.ts`: dependía de que `0023_email_templates.sql` fuera la última migración; se reemplaza por cálculo dinámico de migraciones posteriores a `0021_google_login.sql` y rollback en orden inverso sobre BD efímera.
- Grep en `tests/`: ningún otro test afirma "la última migración" (`tests/ops/tick-registry.test.mjs` y `tests/ops/heartbeat.test.mjs` solo verifican ausencia de tick_runs).
- `.cursor/skills/database/schema/README.md`: contradicción con `notes.md` (Virtumall/Prisma vs PostgreSQL 18 + dbmate + `schema.sql`).

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/herramientas-detalle.mdc 801a70f1
