import assert from "node:assert/strict";
import { test } from "node:test";
import { Pool } from "pg";
import {
  DEFAULT_HOME_CONTENT,
} from "../../data/home-editable";
import type { HomePublishedContent } from "../../data/home-editable.types";
import {
  HOME_PUBLISHED_TAG,
  revalidateHomePublished,
} from "../../src/lib/cache/home-tags";
import {
  createPublishedHomeReader,
  loadPublishedHome,
  type HomeCacheFactory,
} from "../../src/features/shop-home/data/home-published";

type LogCall = {
  level: string;
  event: string;
  fields: Record<string, unknown>;
};

function makeLogger() {
  const calls: LogCall[] = [];
  const logger = ((level: string, event: string, fields = {}) => {
    calls.push({ level, event, fields });
  }) as unknown as typeof import("../../src/lib/log/app-log").logEvent;
  return { calls, logger };
}

type Row = {
  version: number;
  content: unknown;
  published_at: Date;
};

function fakeDb(rows: Row[] | (() => Promise<Row[]>)) {
  let queries = 0;
  return {
    queries: () => queries,
    db: {
      query: async () => {
        queries += 1;
        const result = typeof rows === "function" ? await rows() : rows;
        return { rows: result };
      },
    },
  };
}

/** Emula unstable_cache: cachea resultados resueltos, nunca promesas rechazadas. */
function makeFakeCache() {
  const store = new Map<string, { value: unknown; tags: string[] }>();
  let invocations = 0;
  const cacheImpl: HomeCacheFactory = (fn, keyParts, options) => {
    const key = keyParts.join("|");
    return async () => {
      invocations += 1;
      const hit = store.get(key);
      if (hit) return hit.value as Awaited<ReturnType<typeof fn>>;
      const value = await fn();
      store.set(key, { value, tags: options.tags });
      return value;
    };
  };
  return {
    cacheImpl,
    invocations: () => invocations,
    clearTag(tag: string) {
      for (const [key, entry] of store) {
        if (entry.tags.includes(tag)) store.delete(key);
      }
    },
  };
}

test("T-05 publicada se devuelve validada; sin fila → null", async () => {
  const row: Row = {
    version: 3,
    content: DEFAULT_HOME_CONTENT,
    published_at: new Date("2026-12-14T12:00:00.000Z"),
  };
  const fake = fakeDb([row]);
  const loaded = await loadPublishedHome(fake.db);
  assert.equal(fake.queries(), 1);
  assert.equal(loaded?.version, 3);
  assert.deepEqual(loaded?.content, DEFAULT_HOME_CONTENT);
  assert.equal(loaded?.publishedAt, "2026-12-14T12:00:00.000Z");

  const empty = fakeDb([]);
  assert.equal(await loadPublishedHome(empty.db), null);
});

test("T-05 contenido inválido → null + log home.content.invalid", async () => {
  const { calls, logger } = makeLogger();
  const row: Row = {
    version: 2,
    content: { schemaVersion: 2, sections: [] },
    published_at: new Date(),
  };
  const fake = fakeDb([row]);
  const result = await loadPublishedHome(fake.db, logger);
  assert.equal(result, null);
  const logged = calls.find((c) => c.event === "home.content.invalid");
  assert.ok(logged, JSON.stringify(calls));
  assert.equal(logged.level, "error");
  assert.equal(logged.fields.version, 2);
  assert.ok(typeof logged.fields.correlationId === "string");
});

test("T-05 cache hit no consulta DB; invalidación vuelve a consultar", async () => {
  const row: Row = {
    version: 1,
    content: DEFAULT_HOME_CONTENT,
    published_at: new Date("2026-12-14T12:00:00.000Z"),
  };
  const fake = fakeDb([row]);
  const cache = makeFakeCache();
  const { logger } = makeLogger();
  const read = createPublishedHomeReader({
    db: fake.db,
    cacheImpl: cache.cacheImpl,
    logger,
  });
  const first = await read();
  const second = await read();
  assert.equal(first?.version, 1);
  assert.equal(second?.version, 1);
  assert.equal(fake.queries(), 1);
  assert.equal(cache.invocations(), 2);

  cache.clearTag(HOME_PUBLISHED_TAG);
  await read();
  assert.equal(fake.queries(), 2);
});

test("T-05 fallo de BD NO se cachea: devuelve null, loguea y el siguiente request recupera", async () => {
  let shouldFail = true;
  const row: Row = {
    version: 5,
    content: DEFAULT_HOME_CONTENT,
    published_at: new Date("2026-12-14T12:00:00.000Z"),
  };
  const fake = fakeDb(async () => {
    if (shouldFail) throw new Error("connection refused postgres://u:secret@db/x");
    return [row];
  });
  const cache = makeFakeCache();
  const { calls, logger } = makeLogger();
  const read = createPublishedHomeReader({
    db: fake.db,
    cacheImpl: cache.cacheImpl,
    logger,
  });

  const failed = await read();
  assert.equal(failed, null);
  const errLog = calls.find((c) => c.event === "home.published.error");
  assert.ok(errLog, JSON.stringify(calls));
  assert.equal(errLog.level, "error");
  assert.ok(typeof errLog.fields.correlationId === "string");
  assert.equal(String(errLog.fields.message).includes("secret"), false);

  const firstQueries = fake.queries();
  const failedAgain = await read();
  assert.equal(failedAgain, null);
  assert.equal(fake.queries(), firstQueries + 1, "el fallo no debe quedar cacheado");

  shouldFail = false;
  const recovered = await read();
  assert.equal(recovered?.version, 5);
  const afterRecovery = fake.queries();
  const cachedHit = await read();
  assert.equal(cachedHit?.version, 5);
  assert.equal(fake.queries(), afterRecovery, "el éxito sí se cachea");
});

test("T-05 invalidación llama revalidateTag con expire 0 y loguea si falla", () => {
  const tags: Array<{ tag: string; profile: { expire: number } }> = [];
  assert.equal(
    revalidateHomePublished({
      revalidateTag: (tag, profile) => tags.push({ tag, profile }),
    }),
    true,
  );
  assert.deepEqual(tags, [{ tag: HOME_PUBLISHED_TAG, profile: { expire: 0 } }]);

  const { calls, logger } = makeLogger();
  assert.equal(
    revalidateHomePublished({
      revalidateTag: () => {
        throw new Error("cache rota");
      },
      logger,
    }),
    false,
  );
  const logged = calls.find((c) => c.event === "home.cache.revalidate_error");
  assert.ok(logged);
  assert.equal(logged.fields.tag, HOME_PUBLISHED_TAG);
});

test("T-05 integración PG: lee published de home y rollback deja la BD intacta", async (t) => {
  const url = process.env.DATABASE_URL_TEST;
  if (!url) {
    t.skip("DATABASE_URL_TEST ausente");
    return;
  }
  const pool = new Pool({ connectionString: url, max: 1 });
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const before = await loadPublishedHome(client);
    assert.equal(before, null);
    await client.query(
      `INSERT INTO page_versions (page_id, version, status, schema_version, content, published_at, change_kind)
       SELECT p.id, 1, 'published', 1, $1::jsonb, now(), 'publish'
       FROM storefront_pages p WHERE p.slug = 'home'`,
      [JSON.stringify(DEFAULT_HOME_CONTENT)],
    );
    const loaded = await loadPublishedHome(client);
    assert.ok(loaded);
    assert.equal(loaded.version, 1);
    assert.deepEqual(loaded.content, DEFAULT_HOME_CONTENT);
    assert.match(loaded.publishedAt, /^\d{4}-\d{2}-\d{2}T/);

    // Borrador no publicado no se devuelve.
    await client.query("UPDATE page_versions SET status = 'archived' WHERE version = 1");
    await client.query(
      `INSERT INTO page_versions (page_id, version, status, schema_version, content)
       SELECT p.id, 2, 'draft', 1, $1::jsonb
       FROM storefront_pages p WHERE p.slug = 'home'`,
      [JSON.stringify(DEFAULT_HOME_CONTENT)],
    );
    assert.equal(await loadPublishedHome(client), null);
    await client.query("ROLLBACK");
  } finally {
    client.release();
    await pool.end();
  }
});

const _typeCheck: HomePublishedContent | null = null;
void _typeCheck;
