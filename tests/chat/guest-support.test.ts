import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import type { Pool, PoolClient } from "pg";
import {
  ensureSchemaOnce,
  isHappyPathAvailable,
  openHarnessPool,
  resolveTestDatabaseUrl,
  withTestTransaction,
} from "../../scripts/pg-test-harness.mjs";
import { BusinessError } from "../../src/lib/errors/problem.ts";
import { generateOpaqueToken } from "../../src/lib/tokens/opaque-token.ts";
import { createRequest, CHAT_CREATE_LIMIT } from "../../src/features/chat/application/create-request.ts";
import { listRequests } from "../../src/features/chat/application/list-requests.ts";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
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

async function seedGuestOrder(c: PoolClient | Pool): Promise<{ orderId: string; token: string }> {
  const id = randomUUID();
  const token = generateOpaqueToken();
  await c.query(
    `INSERT INTO orders
       (id, guest_email, buyer_type, access_token_hash, status, price_audience, fx_rate_to_bob, subtotal, total, paid_at)
     VALUES ($1, $2, 'guest', $3, 'paid', 'client', 1, 10, 10, now())`,
    [id, `guest-${id}@test.local`, token.hash],
  );
  return { orderId: id, token: token.plaintext };
}

function isCode(code: string) {
  return (error: unknown) => error instanceof BusinessError && error.code === code;
}

test("invitado: order_issue duplicado abierto, token ajeno/inválido y sin fuga a otro pedido", { skip: gated }, async () => {
  const p = await pool();
  await withTestTransaction(p, async (c) => {
    const a = await seedGuestOrder(c);
    const b = await seedGuestOrder(c);

    // El pedido sale SIEMPRE del token: un orderId ajeno en el body se ignora.
    const first = await createRequest(c, {
      topic: "order_issue",
      note: "no canjea el código",
      orderId: b.orderId,
      viewer: { kind: "guest", orderToken: a.token },
    });
    assert.ok(first.accessToken);
    assert.equal(first.request.topic, "order_issue");

    const duplicate = await createRequest(c, {
      topic: "order_issue",
      note: "otra nota",
      orderId: b.orderId,
      viewer: { kind: "guest", orderToken: a.token },
    });
    assert.equal(duplicate.request.id, first.request.id);
    assert.equal(duplicate.accessToken, null);

    const listA = await listRequests(c, {
      viewer: { kind: "guest", token: a.token },
      limit: 20,
      offset: 0,
    });
    assert.deepEqual(listA.map((r) => r.id), [first.request.id]);

    const listB = await listRequests(c, {
      viewer: { kind: "guest", token: b.token },
      limit: 20,
      offset: 0,
    });
    assert.equal(listB.length, 0, "token de otro pedido no lista solicitudes ajenas");

    await assert.rejects(
      listRequests(c, {
        viewer: { kind: "guest", token: "token-invalido" },
        limit: 20,
        offset: 0,
      }),
      isCode("CHAT_ORDER_ACCESS_DENIED"),
    );
    await assert.rejects(
      createRequest(c, {
        topic: "order_issue",
        note: "x",
        viewer: { kind: "guest", orderToken: "token-invalido" },
      }),
      isCode("CHAT_ORDER_ACCESS_DENIED"),
    );
  });
});

test("invitado: rate limit de creación ⇒ CHAT_RATE_LIMITED", { skip: gated }, async () => {
  const p = await pool();
  await withTestTransaction(p, async (c) => {
    const order = await seedGuestOrder(c);
    for (let i = 0; i < CHAT_CREATE_LIMIT; i++) {
      await createRequest(c, {
        topic: "order_issue",
        note: `intento ${i}`,
        viewer: { kind: "guest", orderToken: order.token },
      });
    }
    await assert.rejects(
      createRequest(c, {
        topic: "order_issue",
        note: "fuera de límite",
        viewer: { kind: "guest", orderToken: order.token },
      }),
      isCode("CHAT_RATE_LIMITED"),
    );
  });
});

test("vista invitado: force-dynamic, panel sin token por props y sin persistir token", () => {
  const page = readFileSync(
    join(root, "src/app/(shop)/pedido/[token]/page.tsx"),
    "utf8",
  );
  assert.match(page, /export const dynamic = "force-dynamic"/);
  assert.match(page, /viewer:\s*\{\s*kind:\s*"guest"/);
  assert.match(page, /<GuestSupportPanel\s+initialRequests=\{initialRequests\}/);
  assert.equal(/GuestSupportPanel[^>]*token=/.test(page), false);
  assert.match(page, /<OrderSupportSection/);

  const panel = readFileSync(
    join(root, "src/features/chat/components/guest-support-panel.tsx"),
    "utf8",
  );
  assert.match(panel, /useParams/);
  assert.match(panel, /topic:\s*"order_issue"/);
  assert.match(panel, /orderToken/);
  assert.equal(/localStorage|sessionStorage/.test(panel), false);
  assert.equal(/accessToken/.test(panel.replace(/accessToken\?: string \| null/g, "")), true);

  // S6/S5: los hilos de invitado reciben tema y reglas de cierre derivadas del
  // servidor (sin botón para order_issue/manual_request, que no puede cerrar).
  assert.match(page, /topic:\s*request\.topic/);
  assert.match(page, /canClose:\s*request\.canClose/);
  assert.match(page, /closeBlockedReason:\s*request\.closeBlockedReason/);
  const threads = readFileSync(
    join(root, "src/features/chat/components/guest-chat-threads.tsx"),
    "utf8",
  );
  assert.match(threads, /topic=\{thread\.topic\}/);
  assert.match(threads, /canClose=\{thread\.canClose === true\}/);
  assert.match(threads, /closeBlockedReason=\{thread\.closeBlockedReason \?\? null\}/);
  assert.equal(/dangerouslySetInnerHTML/.test(threads), false);
  assert.equal(/\bsetInterval\s*\(/.test(threads), false);
});

test("vista invitado: contacto desde delivery.support usa buildSupportChannels y oculta NULL", () => {
  const section = readFileSync(
    join(root, "src/features/entrega/components/order-support-section.tsx"),
    "utf8",
  );
  assert.match(section, /buildSupportChannels\(support\)/);
  assert.match(section, /El canal de soporte no está configurado todavía/);
  assert.match(section, /Ver mis solicitudes/);
  assert.match(section, /\/cuenta\/soporte-garantias/);
  assert.equal(/TU_NUMERO/.test(section), false);
});
