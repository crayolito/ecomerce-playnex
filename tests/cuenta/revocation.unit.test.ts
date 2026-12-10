/**
 * Revocación de sesiones (D5/D6): SQL exacto y reloj inyectado con un cliente
 * falso. Es el test que da señal de mutación sobre `revoke-all-sessions.ts`
 * (AC-Q3); la verdad de runtime la aporta `account-flows.integration.test.ts`
 * contra `playnex_test`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import type { PoolClient } from "pg";
import {
  revokeAllSessions,
  revokeAllSessionsExcept,
} from "../../src/lib/session/revoke-all-sessions.ts";

type Call = { sql: string; params: unknown[] };

function fakeClient(rowCount: number) {
  const calls: Call[] = [];
  const client = {
    query: async (sql: string, params: unknown[]) => {
      calls.push({ sql, params });
      return { rows: [], rowCount };
    },
  };
  return { calls, client: client as unknown as PoolClient };
}

const NOW = new Date("2026-03-04T05:06:07.000Z");
const clock = { now: () => NOW };

test("revokeAllSessions: revoca solo las vigentes del usuario con el reloj inyectado", async () => {
  const { calls, client } = fakeClient(3);
  const revoked = await revokeAllSessions("11111111-1111-1111-1111-111111111111", {
    client,
    clock,
  });
  assert.equal(revoked, 3);
  assert.equal(calls.length, 1);
  assert.match(
    calls[0].sql.replace(/\s+/g, " ").trim(),
    /^UPDATE sessions SET revoked_at = \$1 WHERE user_id = \$2 AND revoked_at IS NULL$/,
  );
  assert.deepEqual(calls[0].params, [
    NOW.toISOString(),
    "11111111-1111-1111-1111-111111111111",
  ]);
});

test("revokeAllSessionsExcept: conserva la sesión actual (hash) y revoca el resto", async () => {
  const { calls, client } = fakeClient(2);
  const keep = Buffer.from("token-hash-actual");
  const revoked = await revokeAllSessionsExcept(
    "22222222-2222-2222-2222-222222222222",
    keep,
    { client, clock },
  );
  assert.equal(revoked, 2);
  assert.equal(calls.length, 1);
  assert.match(
    calls[0].sql.replace(/\s+/g, " ").trim(),
    /^UPDATE sessions SET revoked_at = \$1 WHERE user_id = \$2 AND revoked_at IS NULL AND token_hash <> \$3$/,
  );
  assert.deepEqual(calls[0].params, [
    NOW.toISOString(),
    "22222222-2222-2222-2222-222222222222",
    keep,
  ]);
});

test("revoke sin filas devuelve 0 (idempotente, no lanza)", async () => {
  const { client } = fakeClient(0);
  assert.equal(await revokeAllSessions("3333", { client, clock }), 0);
  assert.equal(await revokeAllSessionsExcept("3333", Buffer.from("x"), { client, clock }), 0);
});
