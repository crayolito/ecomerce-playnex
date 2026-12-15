# Notas de esquema — PlayNex Store

- **Producto:** PlayNex Store (ecommerce).
- **Fuente:** `db/schema.sql` — dump completo de dbmate (`schema_file` en `.dbmate.yml`); PostgreSQL **v1.1** (billetera / saldo propio). Se lee por índice: `INDICE.md` + `tablas/<tabla>.sql`, nunca el dump entero.
- **Motor:** PostgreSQL **18** (`uuidv7()` nativo).
- **Estado del runtime:** baseline dbmate `db/migrations/0001_baseline.sql` (= este `schema.sql`). Migrate = paso deploy aparte; **no** al boot Next. LOCAL vs VPS: topology → Entornos de datos.
- No usar Virtumall ni Prisma como fuente de verdad de este schema.

## Borrado e invariantes (AC-E1…E3)

Soft-delete: `products`, `product_variants`, `categories`, `users`. Allowlist DELETE app: `product_images`, `jobs`, `provider_requests`. Detalle histórico en git; no inventar política distinta a `schema.sql`.

Append-only: `page_versions` tiene trigger `trg_page_versions_append_only` (`0031`): `DELETE` siempre rechazado; drafts editables; `published` solo puede pasar a `archived` sin otros cambios; `archived` es inmutable; columnas de identidad (`id`, `page_id`, `version`, `created_by`, `created_at`, `schema_version`, `restored_from_version`) nunca cambian.

ACL endurecido: `schema_migrations` sin `UPDATE` para roles app (`0032`; `INSERT` aún otorgado, deuda). Default ACL de `public` para tablas/secuencias futuras del rol migrador (`0033`): solo `SELECT, INSERT, UPDATE` en tablas y `USAGE, SELECT` en secuencias; sin `DELETE`/`TRUNCATE` por defecto.

## Runtime de bases

Política de entornos: **`.cursor/skills/database/runtime/topology.md` → sección Entornos de datos**.

## Tests HTTP+BD — excepción consciente a `test-infra`

- La skill `test-infra` (Virtumall) hablaba de `virtumall-test` en `:15437`. **PlayNex no usa ese contenedor** (excepción consciente). PlayNex: Docker `playnex_test` en `127.0.0.1:5433` con `cluster_name=playnex-local-test`. Verify **no** exige compose `virtumall-test`.
- Harness: `scripts/pg-test-harness.mjs`. Target LOCAL loopback, BD/rol `playnex_test`. Doc: `docs/pg-test-local.md`.

## Migraciones (decisión)

- dbmate, paso deploy aparte. Regenerar `schema.sql` con `dbmate dump` **en LOCAL**. Ver `docs/dbmate-migrate.md` y Entornos de datos.
