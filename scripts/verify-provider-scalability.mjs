#!/usr/bin/env node
/**
 * Verificación de escalabilidad (encargo C6): EXPLAIN de las queries calientes
 * con datos inflados en `playnex_vemper_test`. Los índices de 0015 deben
 * aparecer en los planes: claim del tick (provider, next_retry_at),
 * espejo admin keyset (provider, missing_since NULLS FIRST, …) y cola del
 * webhook (source, received_at) WHERE processed_at IS NULL.
 *
 * Solo lectura: crea una tabla temporal con datos grandes y consulta planes.
 * No toca datos de negocio. Gated sin DATABASE_URL_TEST.
 */
import assert from "node:assert/strict";
import { Client } from "pg";
import { resolveTestDatabaseUrl, isHappyPathAvailable } from "../scripts/pg-test-harness.mjs";

const hasDb = isHappyPathAvailable();
if (!hasDb) {
  console.info("C6 EXPLAIN: gated sin DATABASE_URL_TEST");
  process.exit(0);
}

const client = new Client({ connectionString: resolveTestDatabaseUrl() });
await client.connect();

const N = 200_000; // filas infladas por corrida
const PROVIDER = "vemper";

// Tabla de inflado efímera en el esquema público (la prueba conecta sin TX);
// se elimina en finally.
await client.query(`
  CREATE TABLE IF NOT EXISTS c6_provider_orders_big (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    order_item_id uuid NOT NULL,
    provider text NOT NULL,
    status text NOT NULL,
    idempotency_key text NOT NULL,
    external_order_id text,
    retry_count integer NOT NULL DEFAULT 0,
    next_retry_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now()
  )
`);
await client.query("TRUNCATE c6_provider_orders_big");
await client.query(
  `INSERT INTO c6_provider_orders_big (order_item_id, provider, status, idempotency_key, next_retry_at)
   SELECT gen_random_uuid(), $1,
     (ARRAY['pending','unknown','completed','failed','requires_action'])[1 + (i % 5)],
     i::text || '-key',
     now() - (i % 1000) * interval '1 minute'
   FROM generate_series(1, $2) AS i`,
  [PROVIDER, N],
);
// Mismo índice parcial que 0015 crea en provider_orders.
await client.query(`
  CREATE INDEX IF NOT EXISTS ix_c6_work
    ON c6_provider_orders_big (provider, next_retry_at)
    WHERE status IN ('pending', 'processing', 'unknown')
`);
await client.query("ANALYZE c6_provider_orders_big");

let failures = 0;
function check(name, plan, expectedIndex) {
  const planText = JSON.stringify(plan);
  const usesIndex = planText.includes(expectedIndex);
  if (usesIndex) {
    console.info(`✔ ${name}: usa ${expectedIndex}`);
  } else {
    console.error(`✖ ${name}: NO usa ${expectedIndex}`);
    console.error(planText.slice(0, 600));
    failures += 1;
  }
  return plan;
}

try {
  // 1) Claim del tick: FILTER por proveedor + orden por next_retry_at.
  {
    const { rows } = await client.query(
      `EXPLAIN (FORMAT JSON) SELECT id FROM c6_provider_orders_big
       WHERE provider = $1 AND status IN ('pending','processing','unknown')
         AND next_retry_at <= now()
       ORDER BY next_retry_at ASC LIMIT 50`,
      [PROVIDER],
    );
    check("claim del tick", rows[0]["QUERY PLAN"], "ix_c6_work");
  }

  // 2) Espejo admin keyset: provider + missing_since NULLS FIRST + titulo.
  await client.query(`
    CREATE TABLE IF NOT EXISTS c6_provider_variants_big (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      provider text NOT NULL,
      external_price_id text NOT NULL,
      external_title text,
      missing_since timestamptz
    )
  `);
  await client.query("TRUNCATE c6_provider_variants_big");
  await client.query(
    `INSERT INTO c6_provider_variants_big (provider, external_price_id, external_title, missing_since)
     SELECT $1, i::text, 'titulo ' || i::text,
       CASE WHEN i % 3 = 0 THEN NULL ELSE now() - (i % 500) * interval '1 minute' END
     FROM generate_series(1, $2) AS i`,
    [PROVIDER, 50_000],
  );
  await client.query(`
    CREATE INDEX IF NOT EXISTS ix_c6_admin
      ON c6_provider_variants_big (provider, missing_since NULLS FIRST, external_title, external_price_id)
  `);
  await client.query("ANALYZE c6_provider_variants_big");
  {
    const { rows } = await client.query(
      `EXPLAIN (FORMAT JSON) SELECT id, external_title FROM c6_provider_variants_big
       WHERE provider = $1
         AND (missing_since > $2 OR (missing_since IS NULL AND $2 IS NULL) OR (missing_since IS NOT NULL AND $2 IS NOT NULL AND missing_since > $2))
       ORDER BY missing_since NULLS FIRST, external_title, external_price_id
       LIMIT 25`,
      [PROVIDER, new Date("2026-01-01")],
    );
    check("espejo admin keyset", rows[0]["QUERY PLAN"], "ix_c6_admin");
  }

  // 3) Cola del webhook pendiente.
  await client.query(`
    CREATE TABLE IF NOT EXISTS c6_webhook_events_big (
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      source text NOT NULL,
      event_id text NOT NULL,
      received_at timestamptz NOT NULL DEFAULT now(),
      processed_at timestamptz,
      UNIQUE (source, event_id)
    )
  `);
  await client.query("TRUNCATE c6_webhook_events_big");
  await client.query(
    `INSERT INTO c6_webhook_events_big (source, event_id, processed_at)
     SELECT $1, i::text, CASE WHEN i % 4 = 0 THEN NULL ELSE now() END
     FROM generate_series(1, $2) AS i`,
    [PROVIDER, 50_000],
  );
  await client.query(`
    CREATE INDEX IF NOT EXISTS ix_c6_webhook
      ON c6_webhook_events_big (source, received_at)
      WHERE processed_at IS NULL
  `);
  await client.query("ANALYZE c6_webhook_events_big");
  {
    const { rows } = await client.query(
      `EXPLAIN (FORMAT JSON) SELECT id, event_id FROM c6_webhook_events_big
       WHERE source = $1 AND processed_at IS NULL
       ORDER BY received_at ASC LIMIT 50`,
      [PROVIDER],
    );
    check("cola webhook pendiente", rows[0]["QUERY PLAN"], "ix_c6_webhook");
  }

  if (failures > 0) {
    console.error(`C6 EXPLAIN: ${failures} plan(es) sin índice`);
    process.exit(1);
  }
  console.info("C6 EXPLAIN: planes OK con datos grandes");
} finally {
  await client.query("DROP TABLE IF EXISTS c6_provider_orders_big");
  await client.query("DROP TABLE IF EXISTS c6_provider_variants_big");
  await client.query("DROP TABLE IF EXISTS c6_webhook_events_big");
  await client.end();
}
