/**
 * U9 — contrato final de `webhook_events` (`0018_webhook_events_contract.sql`):
 * el cuerpo ya no tiene columnas donde vivir, `body_sha256` es obligatorio y la
 * función de scrub de `0017` fue dropeada.
 *
 * Historia del archivo (declarada, no silenciosa): nació como caracterización
 * del estado previo a `0017` y con `0017` midió el estado intermedio
 * (`raw_body` nullable + body_* + `redact_webhook_events`). Con `0018` esas
 * columnas y la función ya no existen, así que los asserts del estado
 * intermedio NO se pueden correr contra una BD con todas las migraciones
 * aplicadas: se convierten en verificación del apply con el ciclo `up`/`down`
 * explícito y quedan como test skipped con la razón escrita (abajo). El
 * contrato final se verifica acá.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import type { Pool } from "pg";
import {
  ensureSchemaOnce,
  isHappyPathAvailable,
  openHarnessPool,
  resolveTestDatabaseUrl,
  withTestTransaction,
} from "../../scripts/pg-test-harness.mjs";
import { errorCode, insertEvent } from "./fixtures/webhook-events.ts";

const hasDb = isHappyPathAvailable();

let pool: Pool | null = null;

before(async () => {
  if (!hasDb) return;
  const url = resolveTestDatabaseUrl();
  assert.ok(url);
  ensureSchemaOnce(url);
  pool = await openHarnessPool(url);
});

after(async () => {
  if (pool) await pool.end();
});

test("contrato 0018: sin raw_body/payload, body_sha256 NOT NULL y scrub dropeada", { skip: !hasDb }, async () => {
  assert.ok(pool);

  // (a) Las columnas del cuerpo ya no existen; el hash es obligatorio. Es el
  // contrato que `0018` fija (design §4.2) y lo que hace imposible persistir el
  // POST en reposo.
  const cols = await pool.query<{ column_name: string; data_type: string; is_nullable: string }>(
    `SELECT column_name, data_type, is_nullable
       FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'webhook_events'
        AND column_name IN ('raw_body', 'payload', 'body_sha256', 'body_bytes', 'body_redacted')`,
  );
  const byName = new Map(cols.rows.map((row) => [row.column_name, row]));
  assert.equal(byName.has("raw_body"), false);
  assert.equal(byName.has("payload"), false);
  assert.equal(byName.get("body_sha256")?.data_type, "bytea");
  assert.equal(byName.get("body_sha256")?.is_nullable, "NO");
  assert.equal(byName.get("body_bytes")?.data_type, "integer");
  assert.equal(byName.get("body_redacted")?.data_type, "jsonb");

  // (b) `redact_webhook_events` fue dropeada en `0018` (no queda ventana que
  // re-scrubear); la purga sigue viva y SECURITY DEFINER con search_path fijo
  // (una definer sin search_path es vía de escalada).
  const fns = await pool.query<{ proname: string; prosecdef: boolean; proconfig: string[] | null }>(
    `SELECT proname, prosecdef, proconfig FROM pg_proc
      WHERE proname IN ('purge_webhook_events', 'redact_webhook_events')
      ORDER BY proname`,
  );
  assert.deepEqual(fns.rows.map((row) => row.proname), ["purge_webhook_events"]);
  assert.equal(fns.rows[0].prosecdef, true);
  assert.ok((fns.rows[0].proconfig ?? []).includes("search_path=public"));
});

test("contrato 0018: una fila sin body_sha256 viola el NOT NULL (23502)", { skip: !hasDb }, async () => {
  assert.ok(pool);

  // La decisión de `0018` es no fabricar el hash de una fila sin cuerpo: el
  // contrato la vuelve imposible. Acá se fija esa garantía en el esquema (el
  // INSERT sin hash falla y no persiste fila).
  await withTestTransaction(pool, async (client) => {
    await assert.rejects(
      () =>
        client.query(
          `INSERT INTO webhook_events (source, event_id)
           VALUES ('centralone', $1)`,
          [`u9-${randomUUID()}`],
        ),
      (err: unknown) => errorCode(err) === "23502",
    );
  });

  // Contraprueba: una fila con hash (la que escribe el código nuevo) entra.
  await withTestTransaction(pool, async (client) => {
    const id = await insertEvent(client, {
      body: '{"id":"u9-ok"}',
      receivedDaysAgo: 0,
      processed: false,
    });
    const row = await client.query<{ body_sha256: Buffer | null }>(
      `SELECT body_sha256 FROM webhook_events WHERE id = $1`,
      [id],
    );
    assert.ok(row.rows[0].body_sha256);
  });
});

test("AC-SCR-1: estado «0017 sin 0018» — verificación del apply, no de la suite", { skip: true }, () => {
  // Razón del skip (declarada): el scrub intermedio de `0017` solo se observa
  // con `raw_body`/`payload` y la función `redact_webhook_events` presentes, y
  // `0018` ya las dropeó. Para mirarlo hay que correr un ciclo `down 0018`
  // (dbmate) sobre la BD de test y volver a subir; ese ciclo revierte el esquema
  // de la BD COMPARTIDA por todos los archivos de la suite (Node corre cada
  // archivo en su proceso y el runner no garantiza orden), así que no puede
  // vivir acá. Se ejecutó como paso de verificación del apply: `down 0018` →
  // forma de 0017 inspeccionada (raw_body/payload nullable y vacías,
  // body_sha256 nullable) → `up 0018`. La evidencia de U2 (AC-SCR-1 sobre el
  // estado intermedio, con hash de bytes exactos e idempotencia) sigue en la
  // historia del repo.
});

test("AC-SCR-2: el down de 0018 recrea columnas vacías — verificación del apply", { skip: true }, () => {
  // Misma razón que AC-SCR-1: el ciclo `down`/`up` revierte el esquema
  // compartido. Verificado en el apply sobre `playnex_spec_e1_test` (0 filas,
  // sin pérdida): tras `down 0018`, `raw_body text` y `payload jsonb` existen
  // nullable y vacías y `body_sha256` vuelve nullable; tras `up`, las columnas
  // desaparecen de nuevo y `body_sha256` queda NOT NULL. El `down` no revive
  // datos: los cuerpos se destruyeron en 0017/0018 (la restauración es el
  // dump).
});
