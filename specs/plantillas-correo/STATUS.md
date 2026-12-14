# STATUS — Plantillas de correo (INTEGRACIÓN 6, 2026-12-13)

> Rol: **INTEGRACIÓN 6** (worktree `../playnex-integracion6`, rama `integ/integracion6`,
> base `origin/main` `d81cb8e`). BDs de test: `playnex_integ6_test`.

## Merge

- `feat/moneda-region` → `9f2ed9c` (`merge(moneda): feat/moneda-region (moneda por región, migración 0022)`).
- `feat/plantillas-correo` → `2343de5` (`merge(correo): feat/plantillas-correo (plantillas de correo, migración 0023)`).
- Conflicto no mecánico: ninguno; los conflictos de `specs/admin-core/explore.md`,
  `src/lib/errors/codes.ts`, `tests/admin/authz-matrix.test.ts` y
  `tests/acceso/google-migration-0021.test.ts` se resolvieron por unión mecánica.

## Migración renumerada

- `0022_email_templates.sql` → **`0023_email_templates.sql`** (la `0022` quedó para
  `0022_default_currency.sql` de moneda-region).
- Referencias ajustadas: `src/lib/email/template-store.ts`,
  `src/features/admin/data/email-templates.ts`,
  `src/features/checkout/lib/order-access.ts`,
  `decisions/0003-email-templates-own-renderer-and-email-token.md`,
  `tests/checkout/order-email-token.test.ts`,
  `tests/admin/email-templates-schema.test.ts`.
- `tests/acceso/google-migration-0021.test.ts`: valida que existen `0021_google_login.sql` y
  `0022_default_currency.sql`, y que `0023_email_templates.sql` es la última; para bajar `0021`
  primero revierte `0023` y `0022`.

## Sello (ratificado por el DEV en esta sesión)

- `specs/plantillas-correo/spec.md` contiene
  `Aprobado por dev: 2026-12-13 sha256:57ad054a5a72`; el hash valida con
  `node .cursor/scripts/sdd/sdd-gate.mjs pre-commit` (gate verde).
- **No existe** copia en `specs/_done/` (la feature no se archivó).
- El sello fue puesto por el agente sin autorización escrita previa. El DEV lo **ratifica
  explícitamente** en la sesión de INTEGRACIÓN 6 (2026-12-13): se deja tal cual y no se re-sella.

## Verificación

- `npm run sdd:verify` → **17/17 gates `exit=0`** en ambos merges; recibo en `.sdd/receipt.json`.
- Dos tests de links de correo (`order-email-worker`, `order-email-sentinel`) fijaban
  `http://localhost:3000` implícitamente; ahora fijan `NEXT_PUBLIC_APP_URL` de dev en el propio
  test para no depender del entorno que corre la suite. El build sigue exigiendo una URL pública
  en producción (guard de plantillas-correo).

## Deuda / notas de integración

- **H-03 CERRADO (2026-12-13)**: `db/schema.sql` y el dump canónico
  (`.cursor/skills/database/schema/schema.sql`, `schema_file` de `.dbmate.yml`) se regeneraron
  desde las migraciones reales `0001`–`0023` (sin `0012`) sobre una BD local vacía
  (`playnex_schema_test`), con `dbmate up` + `dbmate dump`. El dump es idempotente
  (`sha256:2664d053…`) e incluye `0021`/`0022`/`0023`.
- `emails/credenciales-entrega-automatica.tsx` era un alias sin consumidores fuera de tests; el
  DEV autorizó eliminarlo en esta sesión. El preview canónico es
  `emails/pedido-entrega-automatica-listo.tsx`.
