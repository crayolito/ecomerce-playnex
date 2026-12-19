import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import {
  createContentPageAction, listContentPagesAction, publishContentPageAction, readContentPageAction,
  readContentPageHistoryAction, restoreContentPageVersionAction, saveContentPageDraftAction,
  unpublishContentPageAction,
} from "../../src/features/admin/actions/content-pages.ts";
import { signContentImageUploadAction } from "../../src/features/admin/actions/content-image.ts";
import { __endPoolForTests, getPool } from "../../src/lib/db/pool.ts";
import { hashOpaqueToken } from "../../src/lib/tokens/opaque-token.ts";
import {
  createEphemeralTestDatabase, dropEphemeralTestDatabase, ensureSchemaOnce,
  isHappyPathAvailable, resolveTestDatabaseUrl,
} from "../../scripts/pg-test-harness.mjs";
import { resetRateLimit } from "../../src/lib/rate-limit/memory-rate-limit.ts";
import { revalidatedPaths, resetRevalidations } from "../../scripts/next-cache-stub.mjs";

type RequestContext = { cookie?: string; ip?: string };
const CONTEXT_KEY = "__PLAYNEX_HEADERS_CONTEXT__";

function runInRequest<T>(context: RequestContext, fn: () => Promise<T>): Promise<T> {
  resetRevalidations();
  const jar = { get: (name: string) => (context.cookie ? { name, value: context.cookie } : undefined) };
  Reflect.set(globalThis, CONTEXT_KEY, {
    cookies: jar,
    headers: new Headers(context.ip ? { "x-forwarded-for": context.ip } : {}),
  });
  return fn().finally(() => { Reflect.deleteProperty(globalThis, CONTEXT_KEY); });
}

const available = isHappyPathAvailable();
const dbTest = available ? test : test.skip;
type Actor = { userId: string; plaintext: string };
let admin: Actor;
let customer: Actor;
let ephemeralUrl: string | undefined;

async function seedActor(role: "admin" | "customer"): Promise<Actor> {
  const pool = getPool();
  const plaintext = randomUUID();
  const user = await pool.query<{ id: string }>(
    `INSERT INTO users (email, password_hash, role, status) VALUES ($1, 'x', $2, 'active') RETURNING id`,
    [`${role}-${randomUUID()}@example.test`, role]);
  const userId = user.rows[0]!.id;
  await pool.query(
    `INSERT INTO sessions (user_id, token_hash, expires_at) VALUES ($1, $2, now() + interval '1 hour')`,
    [userId, hashOpaqueToken(plaintext)]);
  return { userId, plaintext };
}

before(async () => {
  if (!available) return;
  const baseUrl = resolveTestDatabaseUrl();
  assert.ok(baseUrl);
  // Este flujo crea páginas y versiones append-only que no se pueden borrar;
  // base efímera propia para no contaminar la BD compartida (p.ej. paginación exacta).
  const ephemeral = await createEphemeralTestDatabase("contentactions", { baseUrl });
  ephemeralUrl = ephemeral.url;
  process.env.DATABASE_URL = ephemeralUrl;
  process.env.PLAYNEX_DB_HARNESS = "1";
  admin = await seedActor("admin");
  customer = await seedActor("customer");
});

after(async () => {
  if (!available) return;
  await getPool().query(`DELETE FROM sessions WHERE user_id = ANY($1::uuid[])`,
    [[admin.userId, customer.userId]]);
  await __endPoolForTests();
  delete process.env.DATABASE_URL;
  delete process.env.PLAYNEX_DB_HARNESS;
  if (ephemeralUrl) await dropEphemeralTestDatabase(ephemeralUrl);
});

function samplePayloads(id = "11111111-1111-4111-8111-111111111111") {
  return {
    listContentPagesAction: { page: 1 },
    readContentPageAction: { id },
    readContentPageHistoryAction: { id, page: 1 },
    createContentPageAction: { title: "T", slug: "authz-t" },
    saveContentPageDraftAction: { id, title: "T", html: "<p>x</p>", expectedVersion: 1 },
    publishContentPageAction: { id, expectedVersion: 1 },
    unpublishContentPageAction: { id, expectedVersion: 1 },
    restoreContentPageVersionAction: { id, version: 1, expectedVersion: 2 },
    signContentImageUploadAction: {},
  } as const;
}

const ACTIONS = {
  listContentPagesAction, readContentPageAction, readContentPageHistoryAction, createContentPageAction,
  saveContentPageDraftAction, publishContentPageAction, unpublishContentPageAction,
  restoreContentPageVersionAction, signContentImageUploadAction,
};

test("U-15 authz: sin sesión 401 y no-admin 403 en las 9 actions, sin invalidar", async () => {
  const payloads = samplePayloads();
  for (const name of Object.keys(ACTIONS) as (keyof typeof ACTIONS)[]) {
    await runInRequest({}, async () => {
      const r = await ACTIONS[name](payloads[name]);
      assert.equal(r.ok, false, name);
      if (!r.ok) assert.equal(r.error.code, "UNAUTHENTICATED", name);
      assert.deepEqual(revalidatedPaths, [], name);
    });
    await runInRequest({ cookie: customer.plaintext }, async () => {
      const r = await ACTIONS[name](payloads[name]);
      assert.equal(r.ok, false, name);
      if (!r.ok) assert.equal(r.error.code, "FORBIDDEN", name);
      assert.deepEqual(revalidatedPaths, [], name);
    });
  }
});

dbTest("U-15 flujo real de actions: ok invalida, errores no invalidan y propagan fields", async () => {
  const slug = `acc-${randomUUID().slice(0, 8)}`;
  let id = "";
  await runInRequest({ cookie: admin.plaintext, ip: "203.0.113.9" }, async () => {
    const created = await createContentPageAction({ title: "Acción", slug });
    assert.ok(created.ok);
    id = created.data.id;
    assert.deepEqual([...revalidatedPaths].sort(), ["/admin/paginas", `/admin/paginas/${id}`, `/${slug}`].sort());
    resetRevalidations();

    const mass = await createContentPageAction({ title: "X", slug: `${slug}-x`, status: "published" });
    assert.equal(mass.ok ? "" : mass.error.code, "VALIDATION_FAILED");
    if (!mass.ok) assert.deepEqual(mass.error.fields, { _: ["unrecognized_keys"] });
    assert.deepEqual(revalidatedPaths, []);
  });

  await runInRequest({ cookie: admin.plaintext, ip: "203.0.113.9" }, async () => {
    const saved = await saveContentPageDraftAction({ id, title: "Acción", html: "<p>x</p>", expectedVersion: 1 });
    assert.ok(saved.ok);
    assert.equal(saved.data.version, 2);
    assert.equal(revalidatedPaths.includes(`/${slug}`), true);
  });

  await runInRequest({ cookie: admin.plaintext, ip: "203.0.113.9" }, async () => {
    const conflict = await saveContentPageDraftAction({ id, title: "Acción", html: "<p>y</p>", expectedVersion: 1 });
    assert.equal(conflict.ok ? "" : conflict.error.code, "PAGE_CONFLICT");
    if (!conflict.ok) assert.equal(typeof conflict.error.correlationId, "string");
    assert.deepEqual(revalidatedPaths, []);
  });

  await runInRequest({ cookie: admin.plaintext, ip: "203.0.113.9" }, async () => {
    const published = await publishContentPageAction({ id, expectedVersion: 2 });
    assert.ok(published.ok);
    assert.equal(published.data.noop, false);
    assert.equal(revalidatedPaths.includes(`/${slug}`), true);
    const noop = await publishContentPageAction({ id, expectedVersion: 2 });
    assert.ok(noop.ok);
    assert.equal(noop.data.noop, true);
  });

  await runInRequest({ cookie: admin.plaintext, ip: "203.0.113.9" }, async () => {
    const unpub = await unpublishContentPageAction({ id, expectedVersion: 2 });
    assert.ok(unpub.ok);
    assert.equal(unpub.data.version, 3);
    const pub = await publishContentPageAction({ id, expectedVersion: 3 });
    assert.ok(pub.ok);
    const saved = await saveContentPageDraftAction({ id, title: "Acción", html: "<p>nuevo</p>", expectedVersion: 3 });
    assert.ok(saved.ok);
    const restored = await restoreContentPageVersionAction({ id, version: 3, expectedVersion: 4 });
    assert.ok(restored.ok);
    assert.equal(restored.data.restoredFromVersion, 3);
  });

  await runInRequest({ cookie: admin.plaintext, ip: "203.0.113.9" }, async () => {
    const list = await listContentPagesAction({ page: 1 });
    assert.ok(list.ok);
    assert.equal(list.data.items.some((item) => item.id === id && item.slug === slug), true);
    const page = await readContentPageAction({ id });
    assert.ok(page.ok);
    assert.equal(page.data.html, "<p>x</p>");
    const history = await readContentPageHistoryAction({ id, page: 1 });
    assert.ok(history.ok);
    assert.equal(history.data.items.length, 2);
    assert.equal(history.data.items.some((item) => item.version === 3 && item.restoredFromVersion === 3), false);
  });
});

dbTest("U-15 sign action: sin env 503, con env firma sin secreto y rate limit 31º", async () => {
  const savedEnv = {
    CLOUDINARY_CLOUD_NAME: process.env.CLOUDINARY_CLOUD_NAME,
    CLOUDINARY_API_KEY: process.env.CLOUDINARY_API_KEY,
    CLOUDINARY_API_SECRET: process.env.CLOUDINARY_API_SECRET,
  };
  const restoreEnv = () => {
    for (const [key, value] of Object.entries(savedEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  };
  try {
    delete process.env.CLOUDINARY_CLOUD_NAME;
    delete process.env.CLOUDINARY_API_KEY;
    delete process.env.CLOUDINARY_API_SECRET;
    await runInRequest({ cookie: admin.plaintext }, async () => {
      const noEnv = await signContentImageUploadAction({});
      assert.equal(noEnv.ok ? "" : noEnv.error.code, "IMAGE_UPLOAD_NOT_CONFIGURED");
    });
    resetRateLimit(`admin:mutation:${admin.userId}`);
    process.env.CLOUDINARY_CLOUD_NAME = "demo-cloud";
    process.env.CLOUDINARY_API_KEY = "123456";
    process.env.CLOUDINARY_API_SECRET = "test-secret";
    await runInRequest({ cookie: admin.plaintext, ip: "203.0.113.9" }, async () => {
      const ok = await signContentImageUploadAction({});
      assert.ok(ok.ok);
      assert.equal(ok.data.folder, "playnexstore/content");
      const json = JSON.stringify(ok.data);
      assert.equal(json.includes("test-secret"), false);
      assert.equal(json.includes("signature") && json.includes("test-secret"), false);
      for (let i = 0; i < 29; i += 1) assert.equal((await signContentImageUploadAction({})).ok, true);
      const limited = await signContentImageUploadAction({});
      assert.equal(limited.ok ? "" : limited.error.code, "RATE_LIMITED");
      if (!limited.ok) assert.equal(typeof limited.error.retryAfterSec, "number");
    });
    const audit = await getPool().query<{ after: Record<string, unknown> }>(
      `SELECT after FROM audit_log WHERE action = 'content.image.sign' ORDER BY id DESC LIMIT 1`);
    assert.equal(JSON.stringify(audit.rows[0]!.after).includes("test-secret"), false);
    assert.equal("signature" in audit.rows[0]!.after, false);
  } finally {
    restoreEnv();
  }
});
