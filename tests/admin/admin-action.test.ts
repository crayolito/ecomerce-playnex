/**
 * U-19 / AC-EM-11, AC-EM-13, AC-EM-10 — `runAdminAction` (nivel 3).
 *
 * Variante de `runAdminMutation` para efectos con I/O de red: la autorización y
 * el rate limit son idénticos, el efecto corre FUERA de transacción y el
 * `audit_log` se inserta después con el resultado real. `runAdminMutation` no
 * cambia: sigue auditando dentro de la misma TX.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import type { Pool, PoolClient } from "pg";
import { z } from "zod";
import {
  ensureSchemaOnce,
  isHappyPathAvailable,
  openHarnessPool,
  resolveTestDatabaseUrl,
  withTestTransaction,
} from "../../scripts/pg-test-harness.mjs";
import {
  runAdminAction,
  runAdminMutation,
  type AdminDeps,
} from "../../src/features/admin/data/admin-mutation.ts";
import { INTERNAL_ERROR, SMTP_NOT_CONFIGURED } from "../../src/lib/errors/codes.ts";
import { BusinessError } from "../../src/lib/errors/problem.ts";
import type { SessionDTO } from "../../src/lib/session/types.ts";

const available = isHappyPathAvailable();
let sharedPool: Pool | null = null;

async function testPool(): Promise<Pool> {
  if (!sharedPool) {
    const url = resolveTestDatabaseUrl();
    assert.ok(url);
    ensureSchemaOnce(url);
    sharedPool = await openHarnessPool(url);
  }
  return sharedPool;
}

after(async () => {
  if (sharedPool) await sharedPool.end();
});

/** Cliente de TX del test con BEGIN/COMMIT/ROLLBACK → savepoints. */
function savepointClient(c: PoolClient, onQuery?: (text: string) => void): PoolClient {
  const wrapper = {
    query: (text: string, params?: unknown[]) => {
      onQuery?.(text);
      if (text === "BEGIN") return c.query("SAVEPOINT admin_action");
      if (text === "COMMIT") return c.query("RELEASE SAVEPOINT admin_action");
      if (text === "ROLLBACK") return c.query("ROLLBACK TO SAVEPOINT admin_action");
      return c.query(text, params);
    },
    release: () => {},
  };
  return wrapper as unknown as PoolClient;
}

function depsFor(
  client: PoolClient,
  session: SessionDTO | null,
  onConnect?: () => void,
  onQuery?: (text: string) => void,
): AdminDeps {
  return {
    getSession: async () => session,
    getIp: async () => null,
    pool: {
      connect: async () => {
        onConnect?.();
        return savepointClient(client, onQuery);
      },
      query: (text: string, params?: unknown[]) => client.query(text, params),
    } as unknown as AdminDeps["pool"],
    invalidate: () => {},
    securitySink: () => {},
  };
}

async function seedAdmin(c: PoolClient): Promise<SessionDTO> {
  const userId = randomUUID();
  await c.query(
    `INSERT INTO users (id, email, password_hash, role)
     VALUES ($1, $2, 'x', 'admin')`,
    [userId, `admin-${userId}@test.local`],
  );
  return { userId, role: "admin" };
}

async function auditCount(c: PoolClient, action: string): Promise<number> {
  const result = await c.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM audit_log WHERE action = $1`,
    [action],
  );
  return result.rows[0]!.n;
}

test("sin sesión ⇒ 401, el efecto no corre y no queda audit", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (c) => {
    const action = `test.admin_action.${randomUUID()}`;
    let ran = 0;
    const result = await runAdminAction(depsFor(c, null), {
      action,
      entityType: "test",
      run: async () => {
        ran += 1;
        return { data: "x", after: { ran } };
      },
    });
    assert.ok(!result.ok);
    assert.equal(result.error.code, "UNAUTHENTICATED");
    assert.equal(ran, 0);
    assert.equal(await auditCount(c, action), 0);
  });
});

test("customer ⇒ 403, el efecto no corre y no queda audit", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (c) => {
    const action = `test.admin_action.${randomUUID()}`;
    let ran = 0;
    const result = await runAdminAction(
      depsFor(c, { userId: randomUUID(), role: "customer" }),
      {
        action,
        entityType: "test",
        run: async () => {
          ran += 1;
          return { data: "x", after: { ran } };
        },
      },
    );
    assert.ok(!result.ok);
    assert.equal(result.error.code, "FORBIDDEN");
    assert.equal(ran, 0);
    assert.equal(await auditCount(c, action), 0);
  });
});

test("rate limit propio ⇒ RATE_LIMITED con retryAfterSec y un solo efecto", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (c) => {
    const admin = await seedAdmin(c);
    const action = `test.admin_action.${randomUUID()}`;
    const deps = depsFor(c, admin);
    const spec = {
      action,
      entityType: "test",
      rateLimit: { key: `test:admin_action:${randomUUID()}`, limit: 1, windowMs: 3_600_000 },
      run: async () => ({ data: "ok", after: { sent: true } }),
    } as const;

    const first = await runAdminAction(deps, spec);
    assert.ok(first.ok);
    assert.equal(first.data, "ok");

    const second = await runAdminAction(deps, spec);
    assert.ok(!second.ok);
    assert.equal(second.error.code, "RATE_LIMITED");
    assert.equal(typeof second.error.retryAfterSec, "number");
    assert.ok((second.error.retryAfterSec ?? 0) >= 1);
    assert.equal(await auditCount(c, action), 1);
  });
});

test("el efecto corre antes de conectar: sin TX abierta durante la red", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (c) => {
    const admin = await seedAdmin(c);
    const action = `test.admin_action.${randomUUID()}`;
    const order: string[] = [];
    const deps = depsFor(c, admin, () => order.push("connect"));

    const result = await runAdminAction(deps, {
      action,
      entityType: "email_template",
      run: async ({ actor, ip }) => {
        assert.deepEqual(actor, { userId: admin.userId });
        assert.equal(ip, null);
        order.push("effect");
        return { data: { eventId: "pedido.manual_pendiente" }, after: { eventId: "pedido.manual_pendiente", result: "sent" } };
      },
    });
    assert.ok(result.ok);
    assert.deepEqual(order, ["effect", "connect"]);

    const audit = await c.query<{ entity_type: string; before: unknown; after: unknown }>(
      `SELECT entity_type, before, after FROM audit_log WHERE action = $1`,
      [action],
    );
    assert.equal(audit.rows.length, 1);
    assert.equal(audit.rows[0]!.entity_type, "email_template");
    assert.equal(audit.rows[0]!.before, null);
    assert.deepEqual(audit.rows[0]!.after, {
      eventId: "pedido.manual_pendiente",
      result: "sent",
    });
  });
});

test("si run() lanza no queda audit de éxito", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (c) => {
    const admin = await seedAdmin(c);
    const action = `test.admin_action.${randomUUID()}`;
    const result = await runAdminAction(depsFor(c, admin), {
      action,
      entityType: "email_template",
      run: async () => {
        throw new BusinessError(SMTP_NOT_CONFIGURED);
      },
    });
    assert.ok(!result.ok);
    assert.equal(result.error.code, "SMTP_NOT_CONFIGURED");
    assert.equal(await auditCount(c, action), 0);
  });
});

test("si falla el audit, devuelve INTERNAL_ERROR y el efecto ya ocurrió", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (c) => {
    const admin = await seedAdmin(c);
    const action = `test.admin_action.${randomUUID()}`;
    const original = console.error;
    console.error = () => {};
    let effected = 0;
    try {
      const result = await runAdminAction(
        depsFor(c, admin, undefined, (text) => {
          if (text.includes("INSERT INTO audit_log")) throw new Error("audit caído");
        }),
        {
          action,
          entityType: "email_template",
          run: async () => {
            effected += 1;
            return { data: "enviado", after: { result: "sent" } };
          },
        },
      );
      assert.ok(!result.ok);
      assert.equal(result.error.code, INTERNAL_ERROR);
      assert.equal(effected, 1);
    } finally {
      console.error = original;
    }
  });
});

test("runAdminMutation no cambia: audita dentro de su TX y revierte junto al mutate", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (c) => {
    const admin = await seedAdmin(c);
    const deps = depsFor(c, admin);
    const schema = z.strictObject({ value: z.number() });
    const okAction = `test.admin_mutation.${randomUUID()}`;

    const ok = await runAdminMutation(deps, { value: 1 }, {
      action: okAction,
      entityType: "test",
      invalidate: null,
      schema,
      mutate: async () => ({
        entityId: null,
        before: null,
        after: { value: 1 },
        data: { value: 1 },
      }),
    });
    assert.ok(ok.ok);
    assert.equal(await auditCount(c, okAction), 1);

    const failAction = `test.admin_mutation.${randomUUID()}`;
    const failed = await runAdminMutation(deps, { value: 2 }, {
      action: failAction,
      entityType: "test",
      invalidate: null,
      schema,
      mutate: async () => {
        throw new BusinessError(SMTP_NOT_CONFIGURED);
      },
    });
    assert.ok(!failed.ok);
    assert.equal(failed.error.code, "SMTP_NOT_CONFIGURED");
    assert.equal(await auditCount(c, failAction), 0);
  });
});
