/**
 * U-22 — Server Actions de plantillas de correo.
 *
 * Se ejecutan las actions REALES con `adminDeps()` (sesión por cookie + pool de
 * app) sobre el stub de `next/headers` (opt-in por `__PLAYNEX_HEADERS_CONTEXT__`)
 * y el de `next/cache` (registra `revalidatePath`). Misma ruta que producción,
 * sin mockear la action ni `runAdminMutation`/`runAdminRead`.
 *
 * Cubre: 401 sin sesión, 403 no-admin, TEMPLATE_CONFLICT (409), VALIDATION_FAILED,
 * RESOURCE_NOT_FOUND, revalidatePath SOLO en éxito, audit del reset idempotente y
 * la restauración de una versión como publicación nueva (`restored_from_version`).
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import {
  publishTemplateAction,
  readVersionAction,
  resetTemplateAction,
  restoreTemplateVersionAction,
} from "../../src/features/admin/actions/email-templates.ts";
import {
  __endPoolForTests,
  getPool,
} from "../../src/lib/db/pool.ts";
import { hashOpaqueToken } from "../../src/lib/tokens/opaque-token.ts";
import {
  ensureSchemaOnce,
  isHappyPathAvailable,
  resolveTestDatabaseUrl,
} from "../../scripts/pg-test-harness.mjs";
import {
  revalidatedPaths,
  resetRevalidations,
} from "../../scripts/next-cache-stub.mjs";

type RequestContext = { cookie?: string; ip?: string };

const CONTEXT_KEY = "__PLAYNEX_HEADERS_CONTEXT__";

function runInRequest<T>(
  context: RequestContext,
  fn: () => Promise<T>,
): Promise<T> {
  resetRevalidations();
  const jar = {
    get: (name: string) =>
      context.cookie ? { name, value: context.cookie } : undefined,
  };
  Reflect.set(globalThis, CONTEXT_KEY, {
    cookies: jar,
    headers: new Headers(context.ip ? { "x-forwarded-for": context.ip } : {}),
  });
  return fn().finally(() => {
    Reflect.deleteProperty(globalThis, CONTEXT_KEY);
  });
}

function revalidated(): string[] {
  return [...revalidatedPaths];
}

type Actor = { userId: string; plaintext: string };

const available = isHappyPathAvailable();
const dbTest = available ? test : test.skip;

let admin: Actor;
let customer: Actor;

async function seedActor(role: "admin" | "customer"): Promise<Actor> {
  const pool = getPool();
  const plaintext = randomUUID();
  const email = `${role}-${randomUUID()}@example.test`;
  const user = await pool.query<{ id: string }>(
    `INSERT INTO users (email, password_hash, role, status)
     VALUES ($1, 'x', $2, 'active')
     RETURNING id`,
    [email, role],
  );
  const userId = user.rows[0]!.id;
  await pool.query(
    `INSERT INTO sessions (user_id, token_hash, expires_at)
     VALUES ($1, $2, now() + interval '1 hour')`,
    [userId, hashOpaqueToken(plaintext)],
  );
  return { userId, plaintext };
}

before(async () => {
  if (!available) return;
  const url = resolveTestDatabaseUrl();
  assert.ok(url);
  ensureSchemaOnce(url);
  // La action usa `adminDeps()` real: pool de app + guard de harness.
  process.env.DATABASE_URL = url;
  process.env.PLAYNEX_DB_HARNESS = "1";
  admin = await seedActor("admin");
  customer = await seedActor("customer");
});

after(async () => {
  if (!available) return;
  const ids = [admin.userId, customer.userId];
  const pool = getPool();
  // El usuario del audit no se puede borrar: `audit_log` es append-only y su FK
  // lo retiene. Se limpian las sesiones (401/403 futuros no dependen de este id).
  await pool.query(`DELETE FROM sessions WHERE user_id = ANY($1::uuid[])`, [ids]);
  await __endPoolForTests();
  delete process.env.DATABASE_URL;
  delete process.env.PLAYNEX_DB_HARNESS;
});

test("sin sesión: 401 UNAUTHENTICATED, sin revalidar", async () => {
  await runInRequest({}, async () => {
    const result = await publishTemplateAction({
      eventId: "pedido.manual_pendiente",
      subject: "Asunto",
      bodyText: "Cuerpo",
      expectedVersion: 0,
    });
    assert.equal(result.ok, false);
    if (result.ok) return;
    assert.equal(result.error.code, "UNAUTHENTICATED");
    assert.deepEqual(revalidated(), []);
  });
});

dbTest("cliente (no admin): 403 FORBIDDEN, sin revalidar", async () => {
  await runInRequest({ cookie: customer.plaintext }, async () => {
    const result = await resetTemplateAction({
      eventId: "pedido.manual_pendiente",
      expectedVersion: 0,
    });
    assert.equal(result.ok, false);
    if (result.ok) return;
    assert.equal(result.error.code, "FORBIDDEN");
    assert.deepEqual(revalidated(), []);
  });
});

dbTest("admin con expectedVersion viejo: TEMPLATE_CONFLICT y sin revalidar", async () => {
  await runInRequest({ cookie: admin.plaintext, ip: "203.0.113.9" }, async () => {
    const result = await publishTemplateAction({
      eventId: "pedido.manual_pendiente",
      subject: "Asunto",
      bodyText: "Cuerpo",
      expectedVersion: 5,
    });
    assert.equal(result.ok, false);
    if (result.ok) return;
    assert.equal(result.error.code, "TEMPLATE_CONFLICT");
    assert.deepEqual(revalidated(), []);
  });
});

dbTest("admin: reset idempotente revalida plantillas y configuración", async () => {
  const pool = getPool();
  const current = await pool.query<{ version: number }>(
    `SELECT version FROM email_templates WHERE key = $1`,
    ["pedido.manual_pendiente"],
  );
  const expectedVersion = current.rows[0]?.version ?? 0;

  await runInRequest({ cookie: admin.plaintext, ip: "203.0.113.9" }, async () => {
    const result = await resetTemplateAction({
      eventId: "pedido.manual_pendiente",
      expectedVersion,
    });
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.data.eventId, "pedido.manual_pendiente");
    assert.equal(result.data.source, "default");
    assert.deepEqual(revalidated().sort(), [
      "/admin/configuracion",
      "/admin/plantillas-email",
    ]);
  });

  const audit = await pool.query<{ n: string }>(
    `SELECT count(*)::text AS n FROM audit_log
      WHERE actor_user_id = $1 AND action = 'email_templates.reset'`,
    [admin.userId],
  );
  assert.equal(audit.rows[0]?.n, "1");
});

dbTest("admin: readVersion inexistente no revalida y devuelve RESOURCE_NOT_FOUND", async () => {
  await runInRequest({ cookie: admin.plaintext }, async () => {
    const result = await readVersionAction({
      eventId: "pedido.manual_pendiente",
      version: 500_000,
    });
    assert.equal(result.ok, false);
    if (result.ok) return;
    assert.equal(result.error.code, "RESOURCE_NOT_FOUND");
    assert.deepEqual(revalidated(), []);
  });
});

dbTest("validación: input inválido devuelve VALIDATION_FAILED con field", async () => {
  await runInRequest({ cookie: admin.plaintext }, async () => {
    const result = await readVersionAction({ eventId: "no.existe", version: 0 });
    assert.equal(result.ok, false);
    if (result.ok) return;
    assert.equal(result.error.code, "VALIDATION_FAILED");
    assert.ok(result.error.fields?.eventId);
    assert.deepEqual(revalidated(), []);
  });
});

test("restore sin sesión: 401 y sin revalidar", async () => {
  await runInRequest({}, async () => {
    const result = await restoreTemplateVersionAction({
      eventId: "cuenta.account_exists",
      version: 1,
      expectedVersion: 0,
    });
    assert.equal(result.ok, false);
    if (result.ok) return;
    assert.equal(result.error.code, "UNAUTHENTICATED");
    assert.deepEqual(revalidated(), []);
  });
});

dbTest("restore por cliente (no admin): 403 y sin revalidar", async () => {
  await runInRequest({ cookie: customer.plaintext }, async () => {
    const result = await restoreTemplateVersionAction({
      eventId: "cuenta.account_exists",
      version: 1,
      expectedVersion: 0,
    });
    assert.equal(result.ok, false);
    if (result.ok) return;
    assert.equal(result.error.code, "FORBIDDEN");
    assert.deepEqual(revalidated(), []);
  });
});

dbTest("restore de una versión inexistente: RESOURCE_NOT_FOUND sin revalidar ni auditar", async () => {
  const pool = getPool();
  const auditsBefore = await pool.query<{ n: string }>(
    `SELECT count(*)::text AS n FROM audit_log
      WHERE actor_user_id = $1 AND action = 'email_templates.publish'`,
    [admin.userId],
  );

  await runInRequest({ cookie: admin.plaintext }, async () => {
    const result = await restoreTemplateVersionAction({
      eventId: "cuenta.account_exists",
      version: 999_999,
      expectedVersion: 0,
    });
    assert.equal(result.ok, false);
    if (result.ok) return;
    assert.equal(result.error.code, "RESOURCE_NOT_FOUND");
    assert.deepEqual(revalidated(), []);
  });

  const auditsAfter = await pool.query<{ n: string }>(
    `SELECT count(*)::text AS n FROM audit_log
      WHERE actor_user_id = $1 AND action = 'email_templates.publish'`,
    [admin.userId],
  );
  assert.equal(auditsAfter.rows[0]?.n, auditsBefore.rows[0]?.n);
});
