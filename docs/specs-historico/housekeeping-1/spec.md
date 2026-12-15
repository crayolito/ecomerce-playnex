# Spec — Housekeeping 1: build args, test de migración 0021 y README de schema

> Feature: `housekeeping-1` · fecha 2026-12-14 · base `origin/main` `16a0956` · rama `ops/housekeeping-1`.
> Alcance estricto: 3 ítems pedidos por el DEV. Sin migraciones, sin push, sin tocar Dokploy/VPS.

## Paths en scope

- `Dockerfile`
- `docs/ops/env-produccion.md`
- `tests/acceso/google-migration-0021.test.ts`
- `.cursor/skills/database/schema/README.md`
- `specs/housekeeping-1/**`

## Problema

1. `Dockerfile` no declaraba `ARG`/`ENV` para las `NEXT_PUBLIC_*` requeridas en build; en producción el guard de `next.config.ts` exige `NEXT_PUBLIC_APP_URL` y falla si no llega como build arg.
2. `tests/acceso/google-migration-0021.test.ts` fijaba `0023_email_templates.sql` como última migración, rompiéndose al agregar migraciones nuevas.
3. `.cursor/skills/database/schema/README.md` mencionaba Virtumall/Prisma y contradecía `notes.md`, dbmate y PostgreSQL 18.

## Criterios de aceptación

- **AC-HK1-1.** `Dockerfile` declara `ARG NEXT_PUBLIC_APP_URL` + `ENV NEXT_PUBLIC_APP_URL=${NEXT_PUBLIC_APP_URL}` en la etapa `builder` antes de `npm run build`, sin valor por defecto.
- **AC-HK1-2.** `docker build` con `--build-arg NEXT_PUBLIC_APP_URL=https://playnexstore.com` (target `builder`) termina en éxito; sin el build arg falla a propósito por el guard de `app-url.ts`.
- **AC-HK1-3.** `docs/ops/env-produccion.md` documenta la sección "Variables de BUILD (Dokploy → Build Args)" con nombres, sin valores secretos.
- **AC-HK1-4.** `tests/acceso/google-migration-0021.test.ts` valida 0021 y su orden/rollback sin fijar cuál es la última migración; pasa en verde sobre BD de test propia.
- **AC-HK1-5.** `.cursor/skills/database/schema/README.md` queda corto y alineado con `notes.md`, `dbmate` y PostgreSQL 18; sin Virtumall/Prisma como fuente de verdad.
- **AC-HK1-6.** `npm run sdd:verify` termina 17/17 con recibo válido y el commit pasa los hooks sin `--no-verify`.

## Fuera de esta spec

- Cambios en Dokploy/VPS, migraciones nuevas, refactors fuera de los 4 archivos listados u otros cambios dentro de `.cursor/`.

## Deuda

- `docs/ops/env-produccion.md` es generado por `scripts/audit-env.mjs --write`; la sección manual de Build Args se perdería si se regenera sin actualizar el generador.
- Flake preexistente en `tests/vemper/load-resilience.test.ts` (colisión de prefijo de UUID en `external_order_id` y cleanup con `order_item_id`), fuera de alcance.

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/constitution-fases.mdc e3160314

Aprobado por dev: 2026-12-14 sha256:482f9facc3c1
