import assert from "node:assert/strict";
import { test } from "node:test";
import { hashOpaqueToken } from "../../src/lib/tokens/opaque-token.ts";
import { revokeSession } from "../../src/lib/session/revoke-session.ts";
import { revokeAllSessions } from "../../src/lib/session/revoke-all-sessions.ts";
import { rotateSessionInTransaction } from "../../src/lib/session/rotate-session.ts";
import { touchLastSeen } from "../../src/lib/session/touch-last-seen.ts";
import { getSession } from "../../src/lib/session/get-session.ts";
import {
  SESSION_IDLE_TTL_MS, SESSION_TOUCH_THROTTLE_MS, type Clock,
} from "../../src/lib/session/types.ts";

type Statement = { sql: string; params: unknown[] };

/** Client fake que captura cada statement (SQL + parámetros) para assertar la query emitida. */
function fakeClient(result: { rows?: Record<string, unknown>[]; rowCount?: number } = {}) {
  const statements: Statement[] = [];
  return {
    statements,
    query: async (sql: string, params: unknown[] = []) => {
      statements.push({ sql: sql.replace(/\s+/g, " ").trim(), params });
      return { rows: result.rows ?? [], rowCount: result.rowCount ?? 1 };
    },
    release: () => {},
  };
}

const clockAt = (iso: string): Clock => ({ now: () => new Date(iso) });

function sessionRow(over: Record<string, unknown> = {}) {
  return {
    id: "11111111-1111-1111-1111-111111111111",
    expires_at: "2026-12-20T00:00:00.000Z",
    last_seen_at: "2026-12-02T10:00:00.000Z",
    revoked_at: null,
    user_id: "22222222-2222-2222-2222-222222222222",
    role: "customer", status: "active", deleted_at: null,
    reseller_authorized_by: null, reseller_authorized_at: null, ...over,
  };
}

function poolWithRows(rows: Record<string, unknown>[]) {
  const statements: Statement[] = [];
  return {
    statements,
    query: async (sql: string, params: unknown[] = []) => {
      statements.push({ sql: sql.replace(/\s+/g, " ").trim(), params });
      return { rows, rowCount: rows.length };
    },
  };
}

test("AC-S4.7 revokeSession por plaintext: solo ese token y solo si sigue activo", async () => {
  const client = fakeClient({ rowCount: 1 });
  const n = await revokeSession({
    plaintext: "cookie-token", client: client as never, clock: clockAt("2026-12-02T12:00:00.000Z"),
  });

  assert.equal(n, 1);
  assert.equal(client.statements.length, 1);
  const [stmt] = client.statements;
  assert.match(stmt.sql, /^UPDATE sessions SET revoked_at = \$1 WHERE token_hash = \$2 AND revoked_at IS NULL$/);
  assert.equal(stmt.params[0], "2026-12-02T12:00:00.000Z");
  assert.deepEqual(stmt.params[1], hashOpaqueToken("cookie-token"));
  assert.doesNotMatch(stmt.sql, /user_id/);
});

test("AC-S4.7 revokeSession por sessionId: guard revoked_at IS NULL", async () => {
  const client = fakeClient({ rowCount: 1 });
  const n = await revokeSession({
    sessionId: "sess-1", client: client as never, clock: clockAt("2026-12-02T12:00:00.000Z"),
  });

  assert.equal(n, 1);
  const [stmt] = client.statements;
  assert.match(stmt.sql, /^UPDATE sessions SET revoked_at = \$1 WHERE id = \$2 AND revoked_at IS NULL$/);
  assert.deepEqual(stmt.params, ["2026-12-02T12:00:00.000Z", "sess-1"]);
});

test("AC-S4.8 revokeAllSessions: todas las del user y reporta rowCount", async () => {
  const client = fakeClient({ rowCount: 3 });
  const n = await revokeAllSessions("u1", {
    client: client as never, clock: clockAt("2026-12-02T12:00:00.000Z"),
  });

  assert.equal(n, 3);
  assert.equal(client.statements.length, 1);
  const [stmt] = client.statements;
  assert.match(stmt.sql, /^UPDATE sessions SET revoked_at = \$1 WHERE user_id = \$2 AND revoked_at IS NULL$/);
  assert.deepEqual(stmt.params, ["2026-12-02T12:00:00.000Z", "u1"]);
});

test("AC-S4.7 rotación al login: revoca ESA sesión e inserta la nueva sin tocar las demás", async () => {
  const client = fakeClient({ rows: [{ id: "new-sess" }], rowCount: 1 });
  const out = await rotateSessionInTransaction({
    userId: "u1", role: "customer", existingToken: "old-cookie",
    client: client as never, clock: clockAt("2026-12-02T12:00:00.000Z"),
  });

  assert.equal(out.created.sessionId, "new-sess");
  assert.deepEqual(out.created.session, { userId: "u1", role: "customer" });
  assert.equal(out.setCookie.value, out.created.plaintext);

  const sqls = client.statements.map((s) => s.sql);
  assert.equal(sqls.length, 2);
  assert.match(sqls[0], /WHERE token_hash = \$2 AND revoked_at IS NULL/);
  assert.equal(client.statements[0].params[1] instanceof Buffer, true);
  assert.deepEqual(client.statements[0].params[1], hashOpaqueToken("old-cookie"));
  assert.match(sqls[1], /^INSERT INTO sessions/);
  for (const sql of sqls) assert.doesNotMatch(sql, /WHERE user_id/);
});

test("AC-S4.7 rotación sin cookie previa: no revoca nada de otros devices", async () => {
  const client = fakeClient({ rows: [{ id: "new-sess" }], rowCount: 1 });
  await rotateSessionInTransaction({
    userId: "u1", role: "admin", existingToken: null,
    client: client as never, clock: clockAt("2026-12-02T12:00:00.000Z"),
  });

  assert.equal(client.statements.length, 1);
  assert.match(client.statements[0].sql, /^INSERT INTO sessions/);
});

test("AC-S4.9 touchLastSeen aplica throttle de 5 min y exige sesión activa", async () => {
  const clock = clockAt("2026-12-02T12:00:00.000Z");
  const client = fakeClient({ rowCount: 1 });
  const touched = await touchLastSeen("sess-1", { client: client as never, clock });

  assert.equal(touched, true);
  const [stmt] = client.statements;
  assert.match(stmt.sql, /revoked_at IS NULL AND last_seen_at <= \$3/);
  assert.equal(stmt.params[0], "2026-12-02T12:00:00.000Z");
  assert.equal(stmt.params[1], "sess-1");
  assert.equal(
    stmt.params[2],
    new Date(Date.parse("2026-12-02T12:00:00.000Z") - SESSION_TOUCH_THROTTLE_MS).toISOString(),
  );
  assert.equal(SESSION_TOUCH_THROTTLE_MS, 5 * 60 * 1000);
});

test("AC-S4.9 touchLastSeen no actualiza si el throttle todavía no venció (rowCount 0)", async () => {
  const noop = fakeClient({ rowCount: 0 });
  assert.equal(
    await touchLastSeen("sess-1", { client: noop as never, clock: clockAt("2026-12-02T12:00:00.000Z") }),
    false,
  );
});

test("AC-S4.4 getSession sin cookie → null sin tocar la BD", async () => {
  const pool = poolWithRows([sessionRow()]);
  assert.equal(await getSession({ plaintext: null, pool: pool as never }), null);
  assert.equal(pool.statements.length, 0);
});

test("AC-S4.3 getSession fila válida relee rol de la BD (JOIN users)", async () => {
  const pool = poolWithRows([sessionRow()]);
  const session = await getSession({
    plaintext: "cookie-token", pool: pool as never, touch: false,
    clock: clockAt("2026-12-02T12:00:00.000Z"),
  });

  assert.deepEqual(session, { userId: "22222222-2222-2222-2222-222222222222", role: "customer" });
  assert.equal(pool.statements.length, 1);
  assert.match(pool.statements[0].sql, /FROM sessions s JOIN users u ON u\.id = s\.user_id/);
  assert.deepEqual(pool.statements[0].params, [hashOpaqueToken("cookie-token")]);
});

test("AC-S4.5 getSession admin intacto", async () => {
  const pool = poolWithRows([sessionRow({ role: "admin" })]);
  const session = await getSession({
    plaintext: "cookie-token", pool: pool as never, touch: false,
    clock: clockAt("2026-12-02T12:00:00.000Z"),
  });
  assert.equal(session?.role, "admin");
});

test("AC-S4.4 getSession fail-closed: revoked/expired/idle/suspended/deleted/reseller inválido → null", async () => {
  const clock = clockAt("2026-12-02T12:00:00.000Z");
  const invalidRows: Record<string, unknown>[] = [
    sessionRow({ revoked_at: "2026-12-01T00:00:00.000Z" }),
    sessionRow({ expires_at: "2026-12-01T00:00:00.000Z" }),
    sessionRow({
      last_seen_at: new Date(Date.parse("2026-12-02T12:00:00.000Z") - SESSION_IDLE_TTL_MS - 1).toISOString(),
    }),
    sessionRow({ status: "suspended" }),
    sessionRow({ deleted_at: "2026-12-01T00:00:00.000Z" }),
    sessionRow({ role: "reseller" }),
  ];

  for (const row of invalidRows) {
    const pool = poolWithRows([row]);
    assert.equal(
      await getSession({ plaintext: "cookie-token", pool: pool as never, touch: false, clock }),
      null,
      `fila inválida debe dar null: ${JSON.stringify(row)}`,
    );
  }
});
