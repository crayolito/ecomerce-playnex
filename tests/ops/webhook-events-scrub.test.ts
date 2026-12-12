/**
 * U2 — `0017_webhook_events_redaccion.sql`: forma del esquema y scrub del
 * cuerpo histórico (AC-SCR-1/2) sobre BD real.
 *
 * Este archivo empezó como CARACTERIZACIÓN del estado previo a la migración
 * (no existían las funciones, `raw_body` era NOT NULL). Con `0017` los asserts
 * se reescribieron al contrato nuevo EN EL MISMO COMMIT porque el contrato
 * cambió por spec (`specs/secretos-en-reposo/spec.md`: AC-SCR-1, AC-SCR-2), no
 * por conveniencia del test.
 *
 * El estado «después de 0017 y antes de 0018» es el que se observa acá: el
 * harness aplica todas las migraciones de una (`ensureSchemaOnce`), así que
 * cada aserción describe la forma intermedia que define el design §4.1.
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
import { insertEvent, sha256Hex, snapshot } from "./fixtures/webhook-events.ts";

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

test("contrato 0017 (a)(b): funciones presentes y raw_body nullable con body_*", { skip: !hasDb }, async () => {
  assert.ok(pool);

  // (a) Antes: pg_proc no conocía ninguna de las dos. Ahora existen, son
  // SECURITY DEFINER y fijan search_path (una definer sin search_path fijo es
  // una vía de escalada: resolvería sha256/convert_to desde otro schema).
  const fns = await pool.query<{ proname: string; prosecdef: boolean; proconfig: string[] | null }>(
    `SELECT proname, prosecdef, proconfig FROM pg_proc
      WHERE proname IN ('purge_webhook_events', 'redact_webhook_events')
      ORDER BY proname`,
  );
  assert.deepEqual(
    fns.rows.map((row) => row.proname),
    ["purge_webhook_events", "redact_webhook_events"],
  );
  for (const fn of fns.rows) {
    assert.equal(fn.prosecdef, true, `${fn.proname} debe ser SECURITY DEFINER`);
    assert.ok(
      (fn.proconfig ?? []).includes("search_path=public"),
      `${fn.proname} debe fijar search_path=public`,
    );
  }

  // (b) Antes: raw_body NOT NULL y sin body_*. Ahora el código nuevo inserta
  // NULL de cuerpo; body_sha256 sigue NULLable porque su NOT NULL es de 0018
  // (después del deploy del código, no antes).
  const cols = await pool.query<{ column_name: string; data_type: string; is_nullable: string }>(
    `SELECT column_name, data_type, is_nullable
       FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'webhook_events'
        AND column_name IN ('raw_body', 'payload', 'body_sha256', 'body_bytes', 'body_redacted')`,
  );
  const byName = new Map(cols.rows.map((row) => [row.column_name, row]));
  assert.equal(byName.get("raw_body")?.is_nullable, "YES");
  assert.equal(byName.get("body_sha256")?.data_type, "bytea");
  assert.equal(byName.get("body_sha256")?.is_nullable, "YES");
  assert.equal(byName.get("body_bytes")?.data_type, "integer");
  assert.equal(byName.get("body_redacted")?.data_type, "jsonb");
});

test("AC-SCR-1: el scrub borra el cuerpo, hashea los bytes exactos y es idempotente", { skip: !hasDb }, async () => {
  assert.ok(pool);
  const sentinel = `GIFT-CENT-${randomUUID()}`;
  // Cuerpo con multibyte: body_bytes debe ser la longitud en BYTES, no en
  // caracteres (un confundido con `.length` rompería el contrato del hash).
  const rawBody = JSON.stringify({
    id: "vp-scr-1",
    status: "completed",
    note: "ñandú 🎁",
    gift_cards: [{ code: sentinel, pin: "PIN-CENT" }],
  });
  const payload = JSON.stringify({
    id: "vp-scr-1",
    gift_cards: [{ code: sentinel, pin: "PIN-CENT" }],
  });

  await withTestTransaction(pool, async (client) => {
    const id = await insertEvent(client, {
      rawBody,
      payload,
      receivedDaysAgo: 3,
      processed: false,
    });
    assert.notEqual(Buffer.byteLength(rawBody, "utf8"), rawBody.length);

    const scrub = await client.query<{ n: number }>(`SELECT redact_webhook_events(5000) AS n`);
    assert.ok(scrub.rows[0].n >= 1);

    const row = await client.query<{
      raw_body: string | null;
      payload: unknown;
      body_sha256: Buffer | null;
      body_bytes: number | null;
      body_redacted: unknown;
    }>(
      `SELECT raw_body, payload, body_sha256, body_bytes, body_redacted
         FROM webhook_events WHERE id = $1`,
      [id],
    );
    assert.equal(row.rows[0].raw_body, null);
    assert.equal(row.rows[0].payload, null);
    assert.equal(row.rows[0].body_sha256?.toString("hex"), sha256Hex(rawBody));
    assert.equal(row.rows[0].body_bytes, Buffer.byteLength(rawBody, "utf8"));
    // El resumen histórico no se re-deriva en SQL (una sola fuente: el código).
    assert.equal(row.rows[0].body_redacted, null);

    const left = await client.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM webhook_events
        WHERE raw_body IS NOT NULL OR payload IS NOT NULL`,
    );
    assert.equal(left.rows[0].n, 0);

    // Idempotencia: la segunda corrida no toca ninguna fila (f(f(x)) = f(x)).
    const before = await snapshot(client);
    const again = await client.query<{ n: number }>(`SELECT redact_webhook_events(5000) AS n`);
    assert.equal(again.rows[0].n, 0);
    const after = await snapshot(client);
    assert.deepEqual(after.rows, before.rows);
  });
});

test("AC-SCR-1: fila con payload pero sin raw_body queda sin hash y no revienta", { skip: !hasDb }, async () => {
  assert.ok(pool);
  await withTestTransaction(pool, async (client) => {
    const id = await insertEvent(client, {
      rawBody: null,
      payload: JSON.stringify({ id: "vp-solo-payload" }),
      receivedDaysAgo: 3,
      processed: false,
    });

    const scrub = await client.query<{ n: number }>(`SELECT redact_webhook_events(5000) AS n`);
    assert.ok(scrub.rows[0].n >= 1);

    const row = await client.query<{
      raw_body: string | null;
      payload: unknown;
      body_sha256: Buffer | null;
      body_bytes: number | null;
    }>(
      `SELECT raw_body, payload, body_sha256, body_bytes
         FROM webhook_events WHERE id = $1`,
      [id],
    );
    // Sin cuerpo original no hay bytes que hashear: NULL, no un error. La fila
    // es irrecuperable de hash y 0018 no puede asumir que todas lo tengan.
    assert.equal(row.rows[0].raw_body, null);
    assert.equal(row.rows[0].payload, null);
    assert.equal(row.rows[0].body_sha256, null);
    assert.equal(row.rows[0].body_bytes, null);
  });
});

test("AC-SCR-2: down 0017 restaura la forma previa (verificación manual, fuera de la suite)", { skip: true }, () => {
  // Razón del skip (declarada, no en silencio): el ciclo `down`/`up` de 0017
  // revierte el esquema de la BD de test COMPARTIDA por todos los archivos de la
  // suite. Node corre cada archivo en su propio proceso y el runner no garantiza
  // orden: otro archivo puede leer el esquema a mitad del ciclo (sin body_* y con
  // kind='credential' permitido) o quedar sin re-aplicar si el ciclo falla entre
  // down y up. El ciclo se ejecutó como paso de verificación del apply sobre la
  // BD de test dedicada del worktree (dbmate down → forma previa inspeccionada →
  // dbmate up) y la salida real está en el reporte de la unidad.
});
