/**
 * Barrido centinela de `secretos-en-reposo` — ÚNICA fuente (T5.3).
 *
 * Lo usan U4 (`tests/vemper/credential-egress-security.test.ts`) y U5
 * (`tests/vemper/provider-orders-egress.test.ts`). Dos copias de la query
 * medirían cosas distintas: por eso `fixtures/credential-egress.ts` lo
 * re-exporta y ningún test la reescribe.
 *
 * Cubre TODAS las tablas base de `public` y las columnas `text`/`varchar`/
 * `json`/`jsonb`. `bytea` queda fuera a propósito: el único bytea con contenido
 * entregable es `deliveries.content_enc` (cifrado) y se verifica aparte
 * descifrándolo con el keyring. `schema_migrations` se excluye porque es
 * metadato del runner, no tabla de negocio.
 */
import type { PoolClient } from "pg";

export async function sweepSentinels(c: PoolClient, sentinels: string[]): Promise<string[]> {
  const columns = await c.query<{ table_name: string; column_name: string }>(
    `SELECT c.table_name, c.column_name
       FROM information_schema.columns c
       JOIN information_schema.tables t
         ON t.table_schema = c.table_schema AND t.table_name = c.table_name
      WHERE c.table_schema = 'public'
        AND t.table_type = 'BASE TABLE'
        AND c.data_type IN ('text', 'character varying', 'json', 'jsonb')
        AND c.table_name <> 'schema_migrations'
      ORDER BY c.table_name, c.column_name`,
  );
  const hits: string[] = [];
  for (const sentinel of sentinels) {
    for (const { table_name, column_name } of columns.rows) {
      // Tabla/columna vienen de `information_schema` (catálogo, no input); el
      // sentinel sí es dato y viaja parametrizado.
      const found = await c.query<{ n: string }>(
        `SELECT count(*)::text AS n
           FROM "public"."${table_name}"
          WHERE "${column_name}"::text LIKE $1`,
        [`%${sentinel}%`],
      );
      if (found.rows[0].n !== "0") hits.push(`${table_name}.${column_name}`);
    }
  }
  return hits;
}
