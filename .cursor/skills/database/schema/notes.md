# Notas de esquema — PlayNex Store

- **Producto:** PlayNex Store (ecommerce).
- **DDL canónico:** `schema.sql` en este directorio — PostgreSQL **v1.1** (billetera / saldo propio).
- **Motor:** PostgreSQL **18** (`uuidv7()` nativo). En versiones anteriores reemplazar `DEFAULT uuidv7()` por `gen_random_uuid()` o generar UUIDv7 en la app.
- **Estado del runtime:** baseline dbmate `db/migrations/0001_baseline.sql` (= este `schema.sql`). ORM/cliente BD de app aún no cableados. Migrate = paso deploy aparte (`.dbmate.yml` + `scripts/dbmate.mjs`); **no** al boot Next. Apply en host gated a OK DEV + Unidades OPS.
- No usar Virtumall ni Prisma como fuente de verdad de este schema.

## Borrado (excepción explícita a `data-safety.md`)

- Soft-delete (`deleted_at`): solo `products`, `product_variants`, `categories`, `users`.
- `storefront_pages` **no** usa `deleted_at`. El ciclo de vida va en `page_versions.status` (`draft` → `published` → `archived`).
- Nunca se borran: `orders`, `payments`, `wallet_ledger`, `audit_log` (y el resto del historial de negocio).
- Hard-delete + backup de retención operativa: `jobs`, `webhook_events.raw_body`, `provider_requests`, tokens vencidos (cuando existan fuera de tabla dedicada).
- `product_images`: hard-delete permitido (referencia a Cloudinary). El borrado del asset en Cloudinary corre en un **job**, **fuera** de la transacción de BD.

## Runtime de bases (Dokploy) — decisión aprobada, sin provisionar hasta spec

- Una instancia PostgreSQL 18 (`pg-prod`). Valores iniciales de memoria (validar con `docker stats`): límite **1536 MB**, reserva **512 MB**, `shared_buffers` **384 MB**, `effective_cache_size` **1 GB**, `work_mem` **4 MB**, `max_connections` **60**, alerta al **75%** de RAM del contenedor.
- Prerrequisito del host (paso 0, lo aplica el DEV): +2 GB de swap **antes** de crear la instancia, más evidencia de `free -m` y `docker stats`. Cada acción Dokploy exige OK del DEV + rollback por paso.
- Tres bases en la misma instancia: `playnexstore`, `playnexstore_qa`, `playnex_test`.
- Cinco roles: `playnex_app_prod` + `playnex_migrator_prod` (solo `playnexstore`); `playnex_app_qa` + `playnex_migrator_qa` (solo `playnexstore_qa`); `playnex_test` (dueño de `playnex_test`). Cada base: `REVOKE CONNECT FROM PUBLIC` y `GRANT CONNECT` solo a sus roles. El migrador es dueño de los objetos; la app recibe privilegios con `ALTER DEFAULT PRIVILEGES`. Sin `DELETE`/`TRUNCATE` salvo `product_images`, `jobs`, `provider_requests`.
- Hasta la fase Catálogo (job Cloudinary): el código **no** borra filas de `product_images` y el admin **no** ofrece eliminar imagen.
- Postgres escucha **solo** en `127.0.0.1` del VPS (nunca puerto público). Acceso desde la máquina del DEV:

```bash
ssh -N -L 15437:127.0.0.1:5432 <user>@187.127.17.128
```

- Backups: dump diario + retención 7–14 días **requerido**. Destino lo configura el DEV (Dokploy / S3-compatible); las llaves **no** pasan por el agente. Sin destino → bloquea go-live con datos reales, **no** la aprobación de `specs/base`.

## Tests HTTP+BD — excepción consciente a `test-infra`

- La skill `test-infra` fija el contenedor local `virtumall-test` (`127.0.0.1:15437`). **PlayNex no usa ese contenedor.** Verify **no** exige compose `virtumall-test`.
- Harness: `scripts/pg-test-harness.mjs` (+ `scripts/pg-test-harness.test.mjs`). Suite: `npm run test:pg-harness`.
- Los tests apuntan a la base `playnex_test` en la instancia Dokploy, con rol `playnex_test`, vía el túnel SSH al puerto local `15437`.
- El runner se niega a ejecutar si el nombre de la base no termina en `_test` (`TEST_DB_REFUSED`) o si el rol no es `playnex_test` (`TEST_ROLE_REFUSED`); DSN a `playnexstore` / `playnexstore_qa` → `TEST_DSN_FORBIDDEN`. Guards **antes** de abrir conexión.
- Cargar el esquema **una vez** por corrida (dbmate `0001`); aislar cada test con transacción + rollback. Pool máximo: **5** conexiones.
- Nunca apuntar suites a `playnexstore` ni a `playnexstore_qa`. Happy path PG queda gated hasta OPS + túnel.

## Migraciones (decisión)

- SQL plano versionado con **dbmate**, como paso de deploy **aparte** (no al boot). Ver `docs/dbmate-migrate.md`.
- `0001_baseline.sql` = contenido actual de `schema.sql`. Después, todo cambio va por migración y `schema.sql` se regenera (`schema_file` en `.dbmate.yml`).
- Comentario de roles en `schema.sql` alineado a `playnex_app_prod` / `playnex_app_qa` con allowlist DELETE `product_images`, `jobs`, `provider_requests`; sin ALTER de tablas de negocio en este ciclo (DDL de negocio entra por dbmate `0001`).
