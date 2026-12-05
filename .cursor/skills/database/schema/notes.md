# Notas de esquema — PlayNex Store

- **Producto:** PlayNex Store (ecommerce).
- **DDL canónico:** `schema.sql` en este directorio — PostgreSQL **v1.1** (billetera / saldo propio).
- **Motor:** PostgreSQL **18** (`uuidv7()` nativo). En versiones anteriores reemplazar `DEFAULT uuidv7()` por `gen_random_uuid()` o generar UUIDv7 en la app.
- **Estado del runtime:** baseline dbmate `db/migrations/0001_baseline.sql` (= este `schema.sql`). ORM/cliente BD de app aún no cableados. Migrate = paso deploy aparte (`.dbmate.yml` + `scripts/dbmate.mjs`); **no** al boot Next. Apply en host gated a OK DEV + Unidades OPS.
- No usar Virtumall ni Prisma como fuente de verdad de este schema.

## Borrado e invariantes (AC-E1…E3) — excepción explícita a `data-safety.md`

Fuente de verdad documental de este ciclo. Debe coincidir con comentario de roles/allowlist en `schema.sql` (footer post-`COMMIT`) y con grants OPS (allowlist DELETE). **No inventar** política distinta a schema/spec.

### Soft-delete vs hard-delete (AC-E1)

- Soft-delete (`deleted_at`): solo `products`, `product_variants`, `categories`, `users`.
- `storefront_pages` **no** usa `deleted_at`. El ciclo de vida va en `page_versions.status` (`draft` → `published` → `archived`).
- **Nunca se borran** (historial de negocio): `orders`, `payments`, `wallet_ledger`, `audit_log`. DDL refuerza append-only en `wallet_ledger` y `audit_log` (`forbid_mutation`). Comentario schema: historial (`orders`, `payments`, `deliveries`, `audit_log`, etc.).
- Hard-delete + backup de retención operativa: `jobs`, `webhook_events.raw_body`, `provider_requests`, tokens vencidos (cuando existan fuera de tabla dedicada).
- **Allowlist DELETE de rol app** (grants PG = comentario `schema.sql`): solo `product_images`, `jobs`, `provider_requests`. App **sin** `DELETE`/`TRUNCATE` fuera de esa lista. Allowlist PG ≠ permiso de ejercitar delete en runtime Base.

### `product_images` + Cloudinary (AC-E2) — contrato futuro / Won't Base

- **Cuando exista** el job (fase Catálogo): `DELETE` de la fila en **TX de BD**; borrado del asset en Cloudinary **fuera** de esa TX.
- Lock de solapamiento: dos corridas concurrentes → **una sola** ejecuta.
- Presupuestos futuros (topology default): ≤ **20** queries/corrida, ≤ **30 s** con **500** ítems.
- **Won't de Base:** no hay job Cloudinary ni hard-delete runtime en este ciclo.

### Veda Must #14 + deuda Catálogo (visible)

- Hasta Catálogo: el código de Base **no** borra filas de `product_images`; el admin **no** ofrece eliminar imagen.
- El job Cloudinary delete + hard-delete runtime = **deuda explícita de fase Catálogo** (no silenciosa; archive debe listarla).

### Recuperar pedido (AC-E3) — solo documentación; sin HTTP en Base

- **Sin** tabla dedicada de tokens de recuperación.
- Invariante futura: rotar `orders.access_token_hash` de los **últimos 10** pedidos del correo solicitado; respuesta **genérica** (no filtrar existencia); **rate limit** cuando nazca el endpoint.
- Implementación HTTP = Won't de Base (feature propia posterior).

## Runtime de bases (Dokploy) — decisión aprobada; provisionar solo con OK DEV

- Una instancia PostgreSQL 18 (`pg-prod`). Valores iniciales de memoria (validar con `docker stats`): límite **1536 MB**, reserva **512 MB**, `shared_buffers` **384 MB**, `effective_cache_size` **1 GB**, `work_mem` **4 MB**, `max_connections` **60**, alerta al **75%** de RAM del contenedor.
- Prerrequisito del host (paso 0, lo aplica el DEV): +2 GB de swap **antes** de crear la instancia, más evidencia de `free -m` y `docker stats`. Cada acción Dokploy exige OK del DEV + rollback por paso.
- Tres bases en la misma instancia: `playnexstore`, `playnexstore_qa`, `playnex_test`.
- Cinco roles: `playnex_app_prod` + `playnex_migrator_prod` (solo `playnexstore`); `playnex_app_qa` + `playnex_migrator_qa` (solo `playnexstore_qa`); `playnex_test` (dueño de `playnex_test`). Cada base: `REVOKE CONNECT FROM PUBLIC` y `GRANT CONNECT` solo a sus roles. El migrador es dueño de los objetos; la app recibe privilegios con `ALTER DEFAULT PRIVILEGES`. Sin `DELETE`/`TRUNCATE` salvo `product_images`, `jobs`, `provider_requests` (detalle + veda Must #14 → sección Borrado e invariantes).
- Postgres escucha **solo** en `127.0.0.1` del VPS (nunca puerto público). Acceso desde la máquina del DEV:

```bash
ssh -N -L 15437:127.0.0.1:5432 <user>@187.127.17.128
```

- Backups: dump diario + retención **7–14 días** **requerido**. Destino lo configura el DEV (Dokploy y/o S3-compatible); las llaves **no** pasan por el agente. Sin destino declarado por DEV → código **`GO_LIVE_DATA_BLOCKED`** (bloquea go-live con datos reales en verify/archive). **No** bloquea `sdd-gate approve` ni apply de unidades repo. Checklist DEV + detalle: `docs/backups-go-live.md`.

## Tests HTTP+BD — excepción consciente a `test-infra`

- La skill `test-infra` fija el contenedor local `virtumall-test` (`127.0.0.1:15437`). **PlayNex no usa ese contenedor.** Verify **no** exige compose `virtumall-test`.
- Harness: `scripts/pg-test-harness.mjs` (+ `scripts/pg-test-harness.test.mjs`). Suite: `npm run test:pg-harness`.
- **Target preferido (DEV / mutation / suites con BD):** contenedor Docker descartable `postgres:18` publicado solo en loopback **`127.0.0.1:5433`**, BD/rol `playnex_test`. Setup: `reports/mutation/_setup-local-pg-tuned.mjs` (tmpfs + durability off solo en este contenedor) + `reports/mutation/_dbmate-local-up.mjs`. DSN: `reports/mutation/local-pg.env` (gitignore). Doc + tabla de tiempos: `docs/pg-test-local.md`. Mutation diario/gate: `docs/mutation-catalogo.md`.
- **Alternativa ops:** misma BD/rol en la instancia Dokploy vía túnel SSH al puerto local **`15437`** (ver `docs/postgres-tunnel.md`). Suites y `openHarnessPool` **rechazan** `:15437` salvo `ALLOW_TUNNEL_TEST=1` o `ALLOW_TUNNEL_MUTATION=1`. Mutation además escribe `INFRA_FAIL` ante ECONN*. **`npx stryker run` directo no está protegido** — usá `npm run mutation:catalogo*`.
- El runner se niega a ejecutar si el nombre de la base no termina en `_test` (`TEST_DB_REFUSED`) o si el rol no es `playnex_test` (`TEST_ROLE_REFUSED`); DSN a `playnexstore` / `playnexstore_qa` → `TEST_DSN_FORBIDDEN`. Guards **antes** de abrir conexión.
- Cargar el esquema **una vez** por corrida (dbmate `0001`); aislar cada test con transacción + rollback. Pool máximo: **5** conexiones.
- Nunca apuntar suites a `playnexstore` ni a `playnexstore_qa`. Happy path PG gated hasta DSN válido + PG arriba.

## Migraciones (decisión)

- SQL plano versionado con **dbmate**, como paso de deploy **aparte** (no al boot). Ver `docs/dbmate-migrate.md`.
- `0001_baseline.sql` = contenido actual de `schema.sql`. Después, todo cambio va por migración y `schema.sql` se regenera (`schema_file` en `.dbmate.yml`).
- Comentario de roles en `schema.sql` alineado a `playnex_app_prod` / `playnex_app_qa` con allowlist DELETE `product_images`, `jobs`, `provider_requests`; sin ALTER de tablas de negocio en este ciclo (DDL de negocio entra por dbmate `0001`).
