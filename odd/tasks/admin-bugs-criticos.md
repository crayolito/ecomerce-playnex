# admin-bugs-criticos — HOME_CONFLICT sin borrador, 22P02 en /admin/conversaciones y warning Edge de node:crypto

Objetivo: corregir los tres bugs críticos del admin: guardar/publicar home cuando la página no tiene filas en `page_versions`, el error `22P02` de `LIMIT "NaN"` en `/admin/conversaciones` y el import de `node:crypto` en `correlation.ts` que dispara warning de Edge Runtime. Branch: `feat/admin-bugs-criticos`. Runner: `npm run test:home-editable`, `npm run test:chat`, `npm run test:observabilidad-db` / `node scripts/run-observability-tests.mjs` según suite vigente.

Paths: src/features/admin/**, tests/home-editable/**, src/features/chat/**, src/app/(admin)/admin/conversaciones/**, tests/chat/**, src/lib/errors/correlation.ts, tests/observabilidad/**
Estado: abierta
Lectura: .cursor/rules/constitution-fases.mdc 932b5e9e
Aprobado por dev: 2026-12-19 sha256:3ed78ee3ea62 (sellado por agente; dev dijo: "Implement the plan as specified")

## Specs

- **S1** — Pedido del dev (textual, errores reportados): «No se pudo guardar el borrador: HOME_CONFLICT · ref. 4196a742-d409-4326-b3ea-1aa3ac6fb0a0» y «No se pudo publicar: HOME_CONFLICT · ref. 20243d6b-adb0-463e-ab6c-c55295e0755a» «por que quise agaeaegr el Apex Legend Coind Xbox Global».
- **S2** — Comportamiento esperado de home (plan aprobado): en `src/features/admin/data/home-write.ts`, cuando la página `home` no tiene borrador, `saveHomeDraftTx` debe crear el borrador inicial (`version = max + 1`, `revision = 1`, contenido copia de la publicada válida o `DEFAULT_HOME_CONTENT`) y continuar con el guardado normal (revisión 2). `publishHomeTx` con `revision = 1` y sin borrador debe crear el borrador desde la publicada o `DEFAULT_HOME_CONTENT` y publicar sin conflicto. Mantener `HOME_CONFLICT` para revisiones realmente desactualizadas (regresión de `tests/home-editable/admin-home-concurrency.test.ts`). Si el cliente manda una revisión distinta de 1 cuando no existe borrador, sigue siendo `HOME_CONFLICT`.
- **S3** — Bug `22P02` (plan aprobado): `ADMIN_CONVERSATIONS_PAGE_SIZE` no puede importarse desde un módulo `"use client"` hacia el server component `src/app/(admin)/admin/conversaciones/page.tsx`; mover la constante a un módulo compartido sin `"use client"` (p. ej. `src/features/chat/domain/page-size.ts`) e importarla en ambos lados. Test que verifique que el listado admin recibe un `limit` numérico y que la página no importa la constante desde el componente cliente (evidencia del bug corregido).
- **S4** — Warning Edge Runtime (plan aprobado): `src/lib/errors/correlation.ts` no importa `node:crypto`; genera UUIDs con `globalThis.crypto.randomUUID()`. Test que verifica que el módulo (y `src/instrumentation.ts`) no arrastra `node:crypto` y que los IDs siguen siendo UUID v4 válidos y únicos.
- **S5** — Riesgo declarado: item 3 (contrato interno de home y mutaciones admin) + escritura de datos nuevos en `page_versions`; sin borrado de datos. Supuestos: en QA `storefront_pages` tiene la fila `home` (baseline `0001`), solo faltan filas en `page_versions`.

## Tasks

- [x] T1 — S1–S2 — inline — pendiente — Crear borrador inicial en save/publish cuando no existe; tests de RED/GREEN de home sin versiones + regresión de concurrencia.
- [x] T2 — S3 — inline — pendiente — Mover `ADMIN_CONVERSATIONS_PAGE_SIZE` a módulo compartido; test del bug.
- [x] T3 — S4 — inline — pendiente — UUID con `globalThis.crypto` en `correlation.ts`; test sin import de `node:crypto`.

## Log

- L1 (2026-12-18): Pedido aprobado por el dev: «ok esta todo claro haremos un plan veremo si podemos trabjar mas rapido en paralelo con agente y terminar rapdio lo que veas prudente para lanzarlo y avanzar rapdio correctamente eso si no se te olvide cumplir .cursor a loq ue correspon no te pido que se rompan las cosas si algun flujo eta comproveonn en lo que toque tomarlo enunc para que no se rompa cositas asi» y «Implement the plan as specified».

- L2 (2026-12-19): Implementación T1–T3 con TDD. **T1 (S1–S2)**: `lockDraft` devuelve `VersionRow | null`; `createInitialDraft` inserta `version=max+1`, `revision=1`, contenido de la publicada válida o `DEFAULT_HOME_CONTENT` (y `schema_version` de la publicada). `saveHomeDraftTx` (recibe `actor` desde `home.ts`) y `publishHomeTx` crean el borrador inicial cuando no existe; revisión ≠ 1 sin borrador sigue siendo `HOME_CONFLICT`; en publish creado inicialmente se omite la comprobación de hash duplicado para publicar sin conflicto; `restoreHomeVersionTx` conserva `HOME_CONFLICT` sin borrador. RED observado en `tests/home-editable/admin-home-empty.test.ts` (4 fallos) y GREEN 4/4; regresión `admin-home-concurrency` y `admin-actions` verdes. **T2 (S3)**: constante movida a `src/features/chat/domain/page-size.ts`; importada por `page.tsx` y `admin-conversations-list.tsx`. RED en `tests/chat/admin-page-size.test.ts`, GREEN 2/2 (corrido también vía `test:entrega`). **T3 (S4)**: `correlation.ts` usa `globalThis.crypto.randomUUID()` sin import `node:crypto`; test en `tests/observabilidad/correlation.test.ts` (RED→GREEN 10/10). Suites: `test:home-editable` exit 0, `test:observabilidad` exit 0, `test:entrega` exit 0; `typecheck` verde; `eslint` limpio; `arch-guard` 0 errores. `Risk: item 3` (cambio de comportamiento en mutaciones admin de home y en frontera server/client de chat; sin migraciones ni borrado de datos).
