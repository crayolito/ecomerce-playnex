/**
 * U2 — `0017_webhook_events_redaccion.sql`: retención de 90 días y CHECK de
 * `messages` (AC-RET-1/2/3, AC-MSG-1) sobre BD real.
 *
 * El archivo empezó como CARACTERIZACIÓN del estado previo (una fila procesada
 * con más de 90 días sobrevivía y `kind='credential'` se aceptaba). Con `0017`
 * los asserts se reescribieron al contrato nuevo EN EL MISMO COMMIT porque el
 * contrato cambió por spec (`specs/secretos-en-reposo/spec.md`), no por
 * conveniencia del test.
 *
 * U9: `0018` dropea `raw_body`/`payload`, así que `insertEvent` deja de
 * insertarlas y provee `body_sha256` (NOT NULL). La retención no medía esas
 * columnas: los asserts de este archivo no cambian de semántica.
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
import { APP_ROLE, errorCode, insertEvent } from "./fixtures/webhook-events.ts";
import { runRetentionPurge } from "../../src/lib/db/purge.ts";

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

test("AC-RET-1: purga solo resueltas con más de 90 días y jamás una pendiente", { skip: !hasDb }, async () => {
  assert.ok(pool);
  await withTestTransaction(pool, async (client) => {
    // Fechas del fixture (sin reloj real simulado).
    const pendingOld = await insertEvent(client, {
      body: '{"id":"pendiente"}',
      receivedDaysAgo: 91,
      processed: false,
    });
    const processedOld = await insertEvent(client, {
      receivedDaysAgo: 91,
      processed: true,
    });
    const errorOld = await insertEvent(client, {
      receivedDaysAgo: 120,
      processed: false,
      processingError: "provider_timeout",
    });
    const processedRecent = await insertEvent(client, {
      receivedDaysAgo: 89,
      processed: true,
    });

    const purge = await client.query<{ n: number }>(`SELECT purge_webhook_events(5000) AS n`);
    assert.equal(purge.rows[0].n, 2);

    const survivors = await client.query<{ id: string }>(
      `SELECT id FROM webhook_events WHERE id = ANY($1::bigint[])`,
      [[pendingOld, processedOld, errorOld, processedRecent]],
    );
    const alive = new Set(survivors.rows.map((row) => row.id));
    assert.equal(alive.has(pendingOld), true, "la ventana de reintento viva nunca se borra");
    assert.equal(alive.has(processedRecent), true);

    const deleted = await client.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM webhook_events WHERE id = ANY($1::bigint[])`,
      [[processedOld, errorOld]],
    );
    assert.equal(deleted.rows[0].n, 0);
  });
});

test("AC-RET-2: segunda corrida devuelve 0 y max_rows=1 borra una víctima por llamada", { skip: !hasDb }, async () => {
  assert.ok(pool);
  await withTestTransaction(pool, async (client) => {
    const older = await insertEvent(client, {
      receivedDaysAgo: 100,
      processed: true,
    });
    const newer = await insertEvent(client, {
      receivedDaysAgo: 95,
      processed: true,
    });

    // max_rows=1: el lote respeta `ORDER BY received_at`, la más vieja primero.
    const first = await client.query<{ n: number }>(`SELECT purge_webhook_events(1) AS n`);
    assert.equal(first.rows[0].n, 1);
    const second = await client.query<{ n: number }>(`SELECT purge_webhook_events(1) AS n`);
    assert.equal(second.rows[0].n, 1);
    // Agotadas las víctimas, la corrida siguiente es un no-op.
    const third = await client.query<{ n: number }>(`SELECT purge_webhook_events(1) AS n`);
    assert.equal(third.rows[0].n, 0);

    const survivors = await client.query<{ id: string }>(
      `SELECT id FROM webhook_events WHERE id = ANY($1::bigint[])`,
      [[older, newer]],
    );
    assert.deepEqual(
      survivors.rows.map((row) => row.id),
      [],
    );
  });
});

test("AC-RET-3: el rol app no puede borrar webhook_events; el borrado vive en la función", { skip: !hasDb }, async (t) => {
  assert.ok(pool);
  const role = await pool.query<{ rolsuper: boolean }>(
    `SELECT rolsuper FROM pg_roles WHERE rolname = $1`,
    [APP_ROLE],
  );
  if (role.rowCount === 0) {
    // Sin el rol app no hay sujeto del assert: se salta explícito, no se
    // reemplaza por una aserción que siempre pase.
    t.skip(`${APP_ROLE} ausente en este cluster`);
    return;
  }

  // `playnex_test` es superusuario y dueño de la tabla: consultar
  // has_table_privilege(current_user, …) sería true por definición y no probaría
  // nada. El AC habla del rol app, así que se evalúa sobre él.
  const deleteRight = await pool.query<{ ok: boolean }>(
    `SELECT has_table_privilege($1, 'webhook_events', 'DELETE') AS ok`,
    [APP_ROLE],
  );
  assert.equal(deleteRight.rows[0].ok, false);

  // Contraprueba: el rol sí tiene lectura/escritura (0008), así que el assert
  // anterior no es un falso positivo por rol sin privilegios.
  const selectRight = await pool.query<{ ok: boolean }>(
    `SELECT has_table_privilege($1, 'webhook_events', 'SELECT') AS ok`,
    [APP_ROLE],
  );
  assert.equal(selectRight.rows[0].ok, true);

  // El rol app solo puede borrar a través de la función SECURITY DEFINER.
  const execRight = await pool.query<{ ok: boolean }>(
    `SELECT has_function_privilege($1, 'purge_webhook_events(integer)', 'EXECUTE') AS ok`,
    [APP_ROLE],
  );
  assert.equal(execRight.rows[0].ok, true);

  // Y PUBLIC no la ejecuta (REVOKE explícito en la migración). Post-0018 solo
  // queda `purge_webhook_events`: `redact_webhook_events` fue dropeada con el
  // contrato final.
  const publicGrants = await pool.query<{ n: number }>(
    `SELECT count(*)::int AS n
       FROM pg_proc p
       CROSS JOIN LATERAL aclexplode(COALESCE(p.proacl, '{}')) a
      WHERE p.proname = 'purge_webhook_events'
        AND a.grantee = 0`,
  );
  assert.equal(publicGrants.rows[0].n, 0);
});

test("AC-MSG-1: kind='credential' viola el CHECK (23514) y text/image/delivery son los kinds válidos", { skip: !hasDb }, async () => {
  assert.ok(pool);

  const constraint = await pool.query<{ def: string }>(
    `SELECT pg_get_constraintdef(oid) AS def
       FROM pg_constraint
      WHERE conrelid = 'messages'::regclass AND conname = 'messages_kind_check'`,
  );
  assert.equal(constraint.rows.length, 1);
  assert.match(constraint.rows[0].def, /'text'/);
  assert.match(constraint.rows[0].def, /'image'/);
  assert.match(constraint.rows[0].def, /'delivery'/);

  // El camino válido sigue vivo: solo texto, con una conversación real.
  await withTestTransaction(pool, async (client) => {
    const conversation = await client.query<{ id: string }>(
      `INSERT INTO conversations (topic, guest_email) VALUES ('general', $1) RETURNING id`,
      [`msg-ok-${randomUUID()}@test.local`],
    );
    const inserted = await client.query<{ id: string }>(
      `INSERT INTO messages (conversation_id, sender_type, kind, body)
       VALUES ($1, 'customer', 'text', 'hola') RETURNING id`,
      [conversation.rows[0].id],
    );
    assert.ok(inserted.rows[0].id);
  });

  // 'credential' ya no se acepta: el error aborta la TX, por eso va en su propia
  // transacción. No persiste fila (el INSERT no llega a ejecutarse).
  await withTestTransaction(pool, async (client) => {
    const conversation = await client.query<{ id: string }>(
      `INSERT INTO conversations (topic, guest_email) VALUES ('general', $1) RETURNING id`,
      [`msg-bad-${randomUUID()}@test.local`],
    );
    await assert.rejects(
      () =>
        client.query(
          `INSERT INTO messages (conversation_id, sender_type, kind, body)
           VALUES ($1, 'customer', 'credential', 'X')`,
          [conversation.rows[0].id],
        ),
      (err: unknown) => errorCode(err) === "23514",
    );
  });
});

test("AC-RET-1 (tick): la pendiente vieja sobrevive y las resueltas viejas se purgan", { skip: !hasDb }, async () => {
  assert.ok(pool);
  // `runRetentionPurge` abre y cierra sus propias transacciones, así que no
  // puede correr dentro de `withTestTransaction`: el fixture se commitea y se
  // limpia en `finally` (ids únicos, sin tocar filas de otros tests).
  const client = await pool.connect();
  const ids: string[] = [];
  try {
    const pending = await insertEvent(client, {
      body: '{"id":"tick-pendiente"}',
      receivedDaysAgo: 91,
      processed: false,
    });
    const resolved = await insertEvent(client, {
      receivedDaysAgo: 120,
      processed: true,
    });
    ids.push(pending, resolved);
    // Sin TX explícita: cada INSERT se confirma solo (el tick abre la suya).

    const run = await runRetentionPurge({
      client,
      correlationId: "ops-webhook-ret",
      budgetMs: 30_000,
    });
    assert.equal(run.error, null);
    // El contador es aditivo: el tick devuelve `webhookEvents` junto al resto.
    assert.equal(typeof run.data.webhookEvents, "number");
    assert.ok((run.data.webhookEvents ?? 0) >= 1);

    const alive = await client.query<{ id: string }>(
      `SELECT id::text AS id FROM webhook_events WHERE id = ANY($1::bigint[])`,
      [[pending, resolved]],
    );
    const survivors = new Set(alive.rows.map((row) => row.id));
    assert.equal(survivors.has(pending), true, "una ventana de reintento viva no se purga jamás");
    assert.equal(survivors.has(resolved), false);
  } finally {
    if (ids.length > 0) {
      await client.query(`DELETE FROM webhook_events WHERE id = ANY($1::bigint[])`, [ids]);
    }
    client.release();
  }
});
