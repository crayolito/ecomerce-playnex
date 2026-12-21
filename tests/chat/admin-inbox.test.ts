import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import type { Pool, PoolClient } from "pg";
import {
  ensureSchemaOnce,
  isHappyPathAvailable,
  openHarnessPool,
  resolveTestDatabaseUrl,
  withTestTransaction,
} from "../../scripts/pg-test-harness.mjs";
import { BusinessError } from "../../src/lib/errors/problem.ts";
import {
  countForAdmin,
  listForAdmin,
} from "../../src/features/chat/data/conversations.ts";
import {
  listAdminRequests,
  listAdminRequestsPage,
} from "../../src/features/chat/application/list-requests.ts";
import { toChatAdminRequestDTO } from "../../src/features/chat/application/dto.ts";
import type { Queryable } from "../../src/features/entrega/data/db.ts";

const gated = isHappyPathAvailable() ? false : "DB de test no disponible";
let sharedPool: Pool | null = null;

async function pool(): Promise<Pool> {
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

const ADMIN_VIEWER = { kind: "user" as const, userId: randomUUID(), role: "admin" as const };

async function seedUser(
  c: PoolClient | Queryable,
  input: { email: string; role?: "customer" | "admin"; anonymized?: boolean },
): Promise<string> {
  const id = randomUUID();
  await c.query(
    `INSERT INTO users (id, email, password_hash, role, anonymized_at)
     VALUES ($1, $2, 'x', $3, $4)`,
    [
      id,
      input.email,
      input.role ?? "customer",
      input.anonymized ? new Date() : null,
    ],
  );
  return id;
}

async function seedGuestConversation(
  c: PoolClient | Queryable,
  input: {
    guestEmail: string;
    topic?: "general";
    status?: "open" | "closed";
    createdAt: string;
    note?: string;
    closedBy?: string;
    closedByType?: "admin";
  },
): Promise<string> {
  const id = randomUUID();
  await c.query(
    `INSERT INTO conversations
       (id, guest_email, topic, status, note, created_at, last_message_at, closed_at, closed_by, closed_by_type)
     VALUES ($1, $2, $3, $4, $5, $6, CASE WHEN $4 = 'open' THEN now() ELSE NULL END, $7, $8, $9)`,
    [
      id,
      input.guestEmail,
      input.topic ?? "general",
      input.status ?? "open",
      input.note ?? null,
      input.createdAt,
      input.status === "closed" ? input.createdAt : null,
      input.closedBy ?? null,
      input.closedByType ?? null,
    ],
  );
  return id;
}

async function seedUserConversation(
  c: PoolClient | Queryable,
  input: {
    userId: string;
    createdAt: string;
    topic?: "general";
    status?: "open" | "closed";
  },
): Promise<string> {
  const id = randomUUID();
  await c.query(
    `INSERT INTO conversations (id, user_id, topic, status, created_at, last_message_at)
     VALUES ($1, $2, $3, $4, $5, CASE WHEN $4 = 'open' THEN now() ELSE NULL END)`,
    [
      id,
      input.userId,
      input.topic ?? "general",
      input.status ?? "open",
      input.createdAt,
    ],
  );
  return id;
}

test("bandeja: filtros combinados status/topic/q exacto, total y orden con desempate", { skip: gated }, async () => {
  const p = await pool();
  await withTestTransaction(p, async (c) => {
    const clientEmail = `cliente-filtro-${randomUUID()}@example.com`;
    const guestEmail = `invitado-filtro-${randomUUID()}@example.com`;
    const userId = await seedUser(c, { email: clientEmail });

    const a = await seedGuestConversation(c, {
      guestEmail,
      createdAt: "2026-01-01T10:00:00.000Z",
      note: "A",
    });
    const b = await seedGuestConversation(c, {
      guestEmail,
      createdAt: "2026-01-01T10:00:00.000Z",
      note: "B",
      status: "closed",
      closedBy: await seedUser(c, {
        email: `admin-cierre-${randomUUID()}@example.com`,
        role: "admin",
      }),
      closedByType: "admin",
    });
    const cRow = await seedUserConversation(c, {
      userId,
      createdAt: "2026-01-02T10:00:00.000Z",
    });

    const all = await listForAdmin(c, { limit: 20, offset: 0 });
    const ids = all.map((r) => r.id);
    assert.ok(ids.indexOf(cRow) < ids.indexOf(b), "orden created_at DESC");
    assert.deepEqual(
      ids.filter((id) => id === a || id === b),
      [a, b].sort((x, y) => (x < y ? 1 : -1)),
      "desempate id DESC",
    );

    const closedPage = await listAdminRequestsPage(c, {
      viewer: ADMIN_VIEWER,
      filters: { status: "closed" },
    });
    assert.equal(closedPage.total, 1);
    assert.deepEqual(closedPage.items.map((x) => x.id), [b]);

    const byGuest = await listAdminRequestsPage(c, {
      viewer: ADMIN_VIEWER,
      status: "open",
      topic: "general",
      q: guestEmail,
    });
    assert.equal(byGuest.total, 1);
    assert.deepEqual(byGuest.items.map((x) => x.id), [a]);

    const byUser = await listAdminRequestsPage(c, {
      viewer: ADMIN_VIEWER,
      q: clientEmail,
    });
    assert.equal(byUser.total, 1);
    assert.deepEqual(byUser.items.map((x) => x.id), [cRow]);

    const partial = await listAdminRequestsPage(c, {
      viewer: ADMIN_VIEWER,
      q: clientEmail.slice(0, 12),
    });
    assert.equal(partial.total, 0, "q no es búsqueda parcial");

    assert.equal(
      await countForAdmin(c, { status: "open", topic: "general", q: guestEmail }),
      1,
    );
  });
});

test("bandeja: q por public_code exacto, masking y sin IDs internos ni tokens", { skip: gated }, async () => {
  const p = await pool();
  await withTestTransaction(p, async (c) => {
    const email = `soporte-codigo-${randomUUID()}@example.com`;
    const adminEmail = `admin-anonimizado-${randomUUID()}@example.com`;
    const userId = await seedUser(c, { email, anonymized: true });
    const adminId = await seedUser(c, {
      email: adminEmail,
      role: "admin",
      anonymized: true,
    });

    const orderCode = `PX-T${randomUUID().slice(0, 8)}`;
    const orderId = randomUUID();
    await c.query(
      `INSERT INTO orders
         (id, public_code, user_id, buyer_type, status, price_audience, fx_rate_to_bob, subtotal, total, paid_at)
       VALUES ($1, $2, $3, 'customer', 'paid', 'client', 1, 10, 10, now())`,
      [orderId, orderCode, userId],
    );

    const id = randomUUID();
    await c.query(
      `INSERT INTO conversations
         (id, user_id, order_id, topic, status, note, closed_at, closed_by, closed_by_type, created_at)
       VALUES ($1, $2, $3, 'general', 'closed', 'nota', now(), $4, 'admin', now())`,
      [id, userId, orderId, adminId],
    );

    const page = await listAdminRequestsPage(c, {
      viewer: ADMIN_VIEWER,
      q: orderCode,
    });
    assert.equal(page.total, 1);
    const item = page.items[0];
    assert.equal(item.id, id);
    assert.equal(item.orderCode, orderCode);
    assert.equal(item.clientAnonymized, true);
    assert.equal(item.closedByAnonymized, true);
    assert.notEqual(item.clientEmail, email);
    assert.ok(item.clientEmail?.includes("•"));
    assert.notEqual(item.closedByEmail, adminEmail);
    assert.ok(item.closedByEmail?.includes("•"));
    assert.equal("orderItemId" in item, false);
    assert.equal("accessToken" in item, false);
    assert.equal("accessTokenHash" in item, false);
  });
});

test("bandeja: no admin recibe CHAT_NOT_PARTICIPANT y DTO conserva campos públicos", { skip: gated }, async () => {
  await assert.rejects(
    () =>
      listAdminRequests(
        {
          query: async () => {
            throw new Error("no debe consultar");
          },
        } as unknown as Queryable,
        { viewer: { kind: "none" } },
      ),
    (err: unknown) => err instanceof BusinessError && err.code === "CHAT_NOT_PARTICIPANT",
  );

  const dto = toChatAdminRequestDTO({
    id: randomUUID(),
    userId: null,
    guestEmail: null,
    orderId: null,
    orderItemId: null,
    topic: "general",
    status: "open",
    note: null,
    accessTokenHash: null,
    closedAt: null,
    closedByType: null,
    lastMessageAt: null,
    closedByEmail: null,
    clientAnonymized: false,
    closedByAnonymized: false,
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    refundId: null,
    refundStatus: null,
    refundAmountBob: null,
    refundDestination: null,
    refundProcessedAt: null,
    orderCode: null,
    clientEmail: "vis@example.com",
  });
  assert.equal(dto.clientEmail, "vis@example.com");
  assert.equal(dto.clientAnonymized, false);
  assert.equal(dto.closedByEmail, null);
});
