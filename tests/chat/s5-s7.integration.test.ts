/**
 * S5/S6/S7 — chat: hilo manual_request por pedido, imágenes adjuntas,
 * borrador/entrega manual y auto-cierre 24 h de general calculado al vuelo.
 */
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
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
import { generateOpaqueToken } from "../../src/lib/tokens/opaque-token.ts";
import { createRequest } from "../../src/features/chat/application/create-request.ts";
import {
  getRequest,
  listAdminRequestsPage,
} from "../../src/features/chat/application/list-requests.ts";
import { closeRequest } from "../../src/features/chat/application/close-request.ts";
import { closeOnResolve } from "../../src/features/chat/application/close-on-resolve.ts";
import {
  getAdminConversation,
  listMessagesForConversation,
  sendMessage,
} from "../../src/features/chat/application/messages.ts";
import {
  completeManualDeliveryFromChat,
  getManualDeliveryContext,
  sendManualDeliveryDraft,
} from "../../src/features/chat/application/manual-delivery.ts";
import {
  normalizeChatImageAttachment,
  signChatImageUpload,
} from "../../src/features/chat/application/images.ts";
import {
  formatDeliveryBody,
  normalizeAccountPool,
  normalizeCodePool,
  deliveryFieldsToRows,
} from "../../src/features/chat/domain/delivery.ts";
import { openContent, sealContent } from "../../src/features/entrega/infra/keyring.ts";
import { consumeRelease } from "../../src/features/entrega/application/consume-release.ts";
import { deliverManual } from "../../src/features/entrega/application/deliver-manual.ts";
import { createProduct, listVariants } from "../../src/features/admin/data/catalog-admin-ops.ts";
import { productCreateSchema } from "../../src/features/admin/data/catalog-schemas.ts";
import type { ChatViewer } from "../../src/features/chat/domain/types.ts";
import {
  cloudinaryUploadFolder,
} from "../../src/lib/cloudinary/sign-upload.ts";
import { validateTopic } from "../../src/features/chat/domain/topic-policy.ts";

const KEY = randomBytes(32);
const KEYRING = Buffer.concat([Buffer.from([1]), Buffer.from([1]), KEY]).toString("base64");
process.env.PLAYNEX_DATA_KEYRING = KEYRING;
process.env.CLOUDINARY_CLOUD_NAME = "test-cloud";

const hasDb = isHappyPathAvailable();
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

function isCode(code: string) {
  return (error: unknown) => error instanceof BusinessError && error.code === code;
}

async function seedUser(c: PoolClient, role: "customer" | "admin" = "customer"): Promise<string> {
  const id = randomUUID();
  await c.query(
    `INSERT INTO users (id, email, password_hash, role) VALUES ($1, $2, 'x', $3)`,
    [id, `s5-${id}@test.local`, role],
  );
  return id;
}

async function seedGuestOrder(c: PoolClient, status = "paid"): Promise<{ orderId: string; token: string }> {
  const id = randomUUID();
  const token = generateOpaqueToken();
  await c.query(
    `INSERT INTO orders
       (id, guest_email, buyer_type, access_token_hash, status, price_audience, fx_rate_to_bob, subtotal, total, paid_at)
     VALUES ($1, $2, 'guest', $3, $4, 'client', 1, 10, 10, now())`,
    [id, `guest-${id}@test.local`, token.hash, status],
  );
  return { orderId: id, token: token.plaintext };
}

async function seedUserOrder(c: PoolClient, userId: string, status = "paid"): Promise<string> {
  const id = randomUUID();
  await c.query(
    `INSERT INTO orders
       (id, user_id, buyer_type, access_token_hash, status, price_audience, fx_rate_to_bob, subtotal, total, paid_at)
     VALUES ($1, $2, 'customer', $3, $4, 'client', 1, 10, 10, now())`,
    [id, userId, generateOpaqueToken().hash, status],
  );
  return id;
}

async function seedManualItem(
  c: PoolClient,
  orderId: string,
  input: {
    manualType?: "code_pool" | "account_pool" | "manual_topup" | null;
    quantity?: number;
    title?: string;
    status?: string;
  } = {},
): Promise<{ itemId: string; productId: string; variantId: string }> {
  const productId = randomUUID();
  const title = input.title ?? `Producto ${productId.slice(0, 6)}`;
  await c.query(
    `INSERT INTO products (id, title, slug, status, manual_fulfillment_type)
     VALUES ($1, $2, $3, 'active', $4)`,
    [productId, title, `p-${productId}`, input.manualType === undefined ? "code_pool" : input.manualType],
  );
  const variantId = randomUUID();
  await c.query(
    `INSERT INTO product_variants
       (id, product_id, name, fulfillment_type, price_mode, list_price, is_enabled)
     VALUES ($1, $2, 'v', 'manual_chat', 'fixed', 10, true)`,
    [variantId, productId],
  );
  const itemId = randomUUID();
  const quantity = input.quantity ?? 1;
  await c.query(
    `INSERT INTO order_items
       (id, order_id, variant_id, product_title, variant_name, fulfillment_type,
        quantity, list_price, unit_price, line_total, fulfillment_status)
     VALUES ($1, $2, $3, $4, 'Variante', 'manual_chat', $5, 10, 10, $6, $7)`,
    [itemId, orderId, variantId, title, quantity, 10 * quantity, input.status ?? "awaiting_manual"],
  );
  return { itemId, productId, variantId };
}

async function seedConversation(
  c: PoolClient,
  input: {
    userId?: string | null;
    guestEmail?: string | null;
    orderId?: string | null;
    topic?: "general" | "order_issue" | "manual_request";
    status?: "open" | "closed";
  },
): Promise<string> {
  const res = await c.query<{ id: string }>(
    `INSERT INTO conversations
       (user_id, guest_email, order_id, order_item_id, topic, status)
     VALUES ($1, $2, $3, NULL, $4, $5) RETURNING id`,
    [
      input.userId ?? null,
      input.guestEmail ?? null,
      input.orderId ?? null,
      input.topic ?? "general",
      input.status ?? "open",
    ],
  );
  return res.rows[0].id;
}

const validImage = {
  publicId: `${cloudinaryUploadFolder()}/chat/unit-1.jpg`,
  version: 17,
  width: 800,
  height: 600,
  format: "jpg",
  bytes: 120_000,
};

test("delivery domain: validación por tipo/cantidad y body legible", () => {
  assert.deepEqual(normalizeCodePool([" A ", "B"], 2), { kind: "code_pool", codes: ["A", "B"] });
  assert.equal(normalizeCodePool(["A"], 2), null);
  assert.equal(normalizeCodePool(["A", " A "], 2), null);
  assert.equal(normalizeCodePool(["A", ""], 2), null);
  assert.equal(normalizeCodePool(["<b>", "B"], 2), null);

  assert.deepEqual(
    normalizeAccountPool(
      [{ email: " a@test.local ", password: "p1", profile: "P", cutoffDate: "2027-01-01" }],
      1,
    ),
    {
      kind: "account_pool",
      accounts: [{ email: "a@test.local", password: "p1", profile: "P", cutoffDate: "2027-01-01" }],
    },
  );
  assert.equal(normalizeAccountPool([{ email: "", password: "p" }], 1), null);
  assert.equal(normalizeAccountPool([{ email: "a", password: "p" }, { email: "b", password: "q" }], 1), null);

  const codesBody = formatDeliveryBody("Curso", { kind: "code_pool", codes: ["A", "B"] });
  assert.match(codesBody, /^Entrega — Curso/);
  assert.match(codesBody, /Código 1: A/);
  assert.match(codesBody, /Código 2: B/);
  const accountsBody = formatDeliveryBody("Cuenta", {
    kind: "account_pool",
    accounts: [{ email: "a@test.local", password: "p", profile: "P", cutoffDate: "2027-01-01" }],
  });
  assert.match(accountsBody, /Unidad 1 · Correo: a@test\.local/);
  assert.match(accountsBody, /Unidad 1 · Contraseña: p/);
  assert.match(accountsBody, /Unidad 1 · Perfil: P/);
  assert.match(accountsBody, /Unidad 1 · Fecha de corte: 2027-01-01/);

  assert.deepEqual(
    deliveryFieldsToRows({ kind: "account_pool", accounts: [{ email: "a", password: "b" }] }),
    [
      { label: "Unidad 1 · Correo", value: "a" },
      { label: "Unidad 1 · Contraseña", value: "b" },
    ],
  );
  const genericFields = {
    kind: "fields" as const,
    fields: [
      { label: "Correo", value: "a@test.local" },
      { label: "Contraseña", value: "secreta" },
    ],
  };
  assert.equal(
    formatDeliveryBody("Producto", genericFields),
    "Entrega — Producto\nCorreo: a@test.local\nContraseña: secreta",
  );
  assert.deepEqual(deliveryFieldsToRows(genericFields), genericFields.fields);
  assert.deepEqual(
    validateTopic({ topic: "manual_request", hasSession: true, orderStatus: "fulfilling", hasAwaitingManual: true }),
    { ok: true },
  );
});

test("S5: manual_request es un hilo por pedido, idempotente y con canClose=false", { skip: !hasDb }, async () => {
  const p = await pool();
  await withTestTransaction(p, async (c) => {
    const order = await seedGuestOrder(c);
    const item1 = await seedManualItem(c, order.orderId, { manualType: "code_pool", quantity: 2 });
    const item2 = await seedManualItem(c, order.orderId, { manualType: "account_pool", quantity: 1 });
    const viewer: ChatViewer = { kind: "guest", token: order.token };

    const created = await createRequest(c, {
      topic: "manual_request",
      orderId: order.orderId,
      viewer: { kind: "guest", orderToken: order.token },
    });
    assert.equal(created.request.canClose, false);
    assert.equal(created.request.closeBlockedReason, "manual_request_auto");

    const row = await c.query<{ order_id: string | null; order_item_id: string | null }>(
      `SELECT order_id, order_item_id FROM conversations WHERE id = $1`,
      [created.request.id],
    );
    assert.equal(row.rows[0].order_id, order.orderId);
    assert.equal(row.rows[0].order_item_id, null);

    // Pedir el hilo con otro ítem del mismo pedido devuelve el MISMO hilo.
    const again = await createRequest(c, {
      topic: "manual_request",
      orderItemId: item2.itemId,
      viewer: { kind: "guest", orderToken: order.token },
    });
    assert.equal(again.request.id, created.request.id);
    assert.equal(again.accessToken, null);

    // Otro pedido obtiene su propio hilo; token ajeno queda denegado.
    const other = await seedGuestOrder(c);
    await seedManualItem(c, other.orderId);
    const otherCreated = await createRequest(c, {
      topic: "manual_request",
      orderId: other.orderId,
      viewer: { kind: "guest", orderToken: other.token },
    });
    assert.notEqual(otherCreated.request.id, created.request.id);
    await assert.rejects(
      createRequest(c, {
        topic: "manual_request",
        orderId: other.orderId,
        viewer: { kind: "guest", orderToken: order.token },
      }),
      isCode("CHAT_ORDER_ACCESS_DENIED"),
    );

    // El invitado lee su hilo con token de pedido y sin token de conversación.
    const fetched = await getRequest(c, {
      conversationId: created.request.id,
      viewer,
    });
    assert.equal(fetched.id, created.request.id);
    assert.equal(fetched.canClose, false);

    // Pedido sin ítems awaiting_manual o terminal ⇒ no crea hilo manual.
    const noManual = await seedGuestOrder(c);
    await assert.rejects(
      createRequest(c, {
        topic: "manual_request",
        orderId: noManual.orderId,
        viewer: { kind: "guest", orderToken: noManual.token },
      }),
      isCode("CHAT_TOPIC_INVALID"),
    );
    const terminal = await seedGuestOrder(c, "completed");
    await seedManualItem(c, terminal.orderId);
    await assert.rejects(
      createRequest(c, {
        topic: "manual_request",
        orderId: terminal.orderId,
        viewer: { kind: "guest", orderToken: terminal.token },
      }),
      isCode("CHAT_TOPIC_INVALID"),
    );
    void item1;
  });
});

test("S5: reglas de cierre por tema y por rol (DTO y backend)", { skip: !hasDb }, async () => {
  const p = await pool();
  await withTestTransaction(p, async (c) => {
    const customer = await seedUser(c);
    const admin = await seedUser(c, "admin");
    const customerViewer: ChatViewer = { kind: "user", userId: customer, role: "customer" };
    const adminViewer: ChatViewer = { kind: "user", userId: admin, role: "admin" };

    // general: cliente dueño puede cerrar; DTO admin también.
    const general = await createRequest(c, { topic: "general", viewer: customerViewer });
    assert.equal(general.request.canClose, true);
    const generalAdminDto = await getRequest(c, {
      conversationId: general.request.id,
      viewer: adminViewer,
    });
    assert.equal(generalAdminDto.canClose, true);
    const closedGeneral = await closeRequest(c, {
      conversationId: general.request.id,
      viewer: customerViewer,
    });
    assert.equal(closedGeneral.status, "closed");

    // order_issue: cliente no puede; admin sí; DTO bloqueado para cliente.
    const issue = await createRequest(c, {
      topic: "order_issue",
      orderId: await seedUserOrder(c, customer),
      viewer: customerViewer,
    });
    assert.equal(issue.request.canClose, false);
    assert.equal(issue.request.closeBlockedReason, "admin_only");
    await assert.rejects(
      closeRequest(c, { conversationId: issue.request.id, viewer: customerViewer }),
      isCode("CHAT_CLOSE_ADMIN_ONLY"),
    );
    const issueAdminDto = await getRequest(c, {
      conversationId: issue.request.id,
      viewer: adminViewer,
    });
    assert.equal(issueAdminDto.canClose, true);
    const closedIssue = await closeRequest(c, {
      conversationId: issue.request.id,
      viewer: adminViewer,
    });
    assert.equal(closedIssue.status, "closed");

    // manual_request: ni cliente ni admin cierran manualmente.
    const order = await seedGuestOrder(c);
    await seedManualItem(c, order.orderId);
    const manual = await createRequest(c, {
      topic: "manual_request",
      orderId: order.orderId,
      viewer: { kind: "guest", orderToken: order.token },
    });
    await assert.rejects(
      closeRequest(c, {
        conversationId: manual.request.id,
        viewer: { kind: "guest", token: order.token },
      }),
      isCode("CHAT_CLOSE_NOT_ALLOWED"),
    );
    await assert.rejects(
      closeRequest(c, { conversationId: manual.request.id, viewer: adminViewer }),
      isCode("CHAT_CLOSE_NOT_ALLOWED"),
    );
    const manualAdminDto = await getRequest(c, {
      conversationId: manual.request.id,
      viewer: adminViewer,
    });
    assert.equal(manualAdminDto.canClose, false);
    assert.equal(manualAdminDto.closeBlockedReason, "manual_request_auto");
  });
});

test("S6: firma Cloudinary chat, allowlist de imagen y authz", { skip: !hasDb }, async () => {
  const p = await pool();
  await withTestTransaction(p, async (c) => {
    const owner = await seedUser(c);
    const other = await seedUser(c);
    const ownerViewer: ChatViewer = { kind: "user", userId: owner, role: "customer" };
    const convId = await seedConversation(c, { userId: owner });

    const env = {
      CLOUDINARY_CLOUD_NAME: "demo-cloud",
      CLOUDINARY_API_KEY: "123456",
      CLOUDINARY_API_SECRET: "super-secret",
      CLOUDINARY_UPLOAD_FOLDER: "playnexstore",
    };
    const signed = await signChatImageUpload(c, {
      conversationId: convId,
      viewer: ownerViewer,
      env,
    });
    assert.equal(signed.cloudName, "demo-cloud");
    assert.equal(signed.apiKey, "123456");
    assert.equal(signed.folder, "playnexstore/chat");
    assert.equal("apiSecret" in signed, false);
    assert.equal(JSON.stringify(signed).includes("super-secret"), false);
    assert.match(signed.signature, /^[0-9a-f]{40}$/);

    await assert.rejects(
      signChatImageUpload(c, { conversationId: convId, viewer: { kind: "user", userId: other, role: "customer" }, env }),
      isCode("CHAT_NOT_PARTICIPANT"),
    );
    await assert.rejects(
      signChatImageUpload(c, { conversationId: convId, viewer: { kind: "none" }, env }),
      isCode("CHAT_NOT_PARTICIPANT"),
    );
    await assert.rejects(
      signChatImageUpload(c, { conversationId: convId, viewer: ownerViewer, env: {} }),
      isCode("IMAGE_UPLOAD_NOT_CONFIGURED"),
    );
    const closed = await seedConversation(c, { userId: owner, status: "closed" });
    await assert.rejects(
      signChatImageUpload(c, { conversationId: closed, viewer: ownerViewer, env }),
      isCode("CHAT_CONVERSATION_CLOSED"),
    );

    assert.ok(normalizeChatImageAttachment(validImage, env));
    assert.equal(normalizeChatImageAttachment({ ...validImage, format: "gif" }, env), null);
    assert.equal(normalizeChatImageAttachment({ ...validImage, bytes: 5 * 1024 * 1024 + 1 }, env), null);
    assert.equal(normalizeChatImageAttachment({ ...validImage, width: 0 }, env), null);
    assert.equal(
      normalizeChatImageAttachment({ ...validImage, publicId: "playnexstore/products/x.jpg" }, env),
      null,
    );
    assert.equal(
      normalizeChatImageAttachment({ ...validImage, publicId: "playnexstore/chat/../x.jpg" }, env),
      null,
    );
    assert.equal(normalizeChatImageAttachment({ ...validImage, secureUrl: "https://x" }, env), null);
  });
});

test("S6: mensaje image con/sin caption, DTO allowlist y rechazos", { skip: !hasDb }, async () => {
  const p = await pool();
  await withTestTransaction(p, async (c) => {
    const owner = await seedUser(c);
    const viewer: ChatViewer = { kind: "user", userId: owner, role: "customer" };
    const convId = await seedConversation(c, { userId: owner });

    const withCaption = await sendMessage(c, {
      conversationId: convId,
      viewer,
      body: "  mirá esto  ",
      image: validImage,
    });
    assert.equal(withCaption.kind, "image");
    assert.equal(withCaption.body, "mirá esto");
    assert.equal(withCaption.imageFormat, "jpg");
    assert.equal(withCaption.imageWidth, 800);
    assert.equal(withCaption.imageHeight, 600);
    assert.match(withCaption.imageSrc ?? "", /^https:\/\/res\.cloudinary\.com\/test-cloud\/image\/upload\//);
    assert.equal(JSON.stringify(withCaption).includes("imagePublicId"), false);
    assert.equal(JSON.stringify(withCaption).includes("public_id"), false);

    const noCaption = await sendMessage(c, {
      conversationId: convId,
      viewer,
      image: validImage,
    });
    assert.equal(noCaption.kind, "image");
    assert.equal(noCaption.body, "");

    const page = await listMessagesForConversation(c, { conversationId: convId, viewer });
    assert.equal(page.items.length, 2);
    assert.equal(page.items[0].kind, "image");

    const dbRow = await c.query<{ kind: string; image_public_id: string; body: string }>(
      `SELECT kind, image_public_id, body FROM messages WHERE id = $1`,
      [withCaption.id],
    );
    assert.equal(dbRow.rows[0].kind, "image");
    assert.equal(dbRow.rows[0].image_public_id, validImage.publicId);
    assert.equal(dbRow.rows[0].body, "mirá esto");

    await assert.rejects(
      sendMessage(c, { conversationId: convId, viewer, image: { ...validImage, format: "gif" } }),
      isCode("CHAT_IMAGE_INVALID"),
    );
    await assert.rejects(
      sendMessage(c, { conversationId: convId, viewer, image: { ...validImage, bytes: 6 * 1024 * 1024 } }),
      isCode("CHAT_IMAGE_INVALID"),
    );
    await assert.rejects(
      sendMessage(c, { conversationId: convId, viewer, image: { ...validImage, publicId: "other/chat/x.jpg" } }),
      isCode("CHAT_IMAGE_INVALID"),
    );
    await assert.rejects(
      sendMessage(c, { conversationId: convId, viewer, body: "<b>x</b>", image: validImage }),
      isCode("VALIDATION_FAILED"),
    );
    await assert.rejects(
      sendMessage(c, { conversationId: convId, viewer, body: "", image: { ...validImage, version: 0 } }),
      isCode("CHAT_IMAGE_INVALID"),
    );
  });
});

test("S7: borrador de entrega (code/account), upsert editable, contexto admin y authz", { skip: !hasDb }, async () => {
  const p = await pool();
  await withTestTransaction(p, async (c) => {
    const customer = await seedUser(c);
    const admin = await seedUser(c, "admin");
    const adminViewer: ChatViewer = { kind: "user", userId: admin, role: "admin" };
    const customerViewer: ChatViewer = { kind: "user", userId: customer, role: "customer" };
    const orderId = await seedUserOrder(c, customer);
    const code = await seedManualItem(c, orderId, { manualType: "code_pool", quantity: 2, title: "Curso Códigos" });
    const account = await seedManualItem(c, orderId, { manualType: "account_pool", quantity: 1, title: "Streaming" });
    const topup = await seedManualItem(c, orderId, { manualType: "manual_topup", quantity: 1, title: "Recarga" });

    const conv = await createRequest(c, {
      topic: "manual_request",
      orderId,
      viewer: customerViewer,
    });

    // No-admin no envía borrador ni lee contexto.
    await assert.rejects(
      sendManualDeliveryDraft(c, {
        conversationId: conv.request.id,
        viewer: customerViewer,
        orderItemId: code.itemId,
        codes: ["A", "B"],
      }),
      isCode("CHAT_NOT_PARTICIPANT"),
    );
    await assert.rejects(
      getManualDeliveryContext(c, { conversationId: conv.request.id, viewer: customerViewer }),
      isCode("CHAT_NOT_PARTICIPANT"),
    );

    // Validaciones de cantidad/tipo.
    await assert.rejects(
      sendManualDeliveryDraft(c, {
        conversationId: conv.request.id,
        viewer: adminViewer,
        orderItemId: code.itemId,
        codes: ["Solo uno"],
      }),
      isCode("DELIVERY_DRAFT_INVALID"),
    );
    await assert.rejects(
      sendManualDeliveryDraft(c, {
        conversationId: conv.request.id,
        viewer: adminViewer,
        orderItemId: code.itemId,
        codes: ["A", "A"],
      }),
      isCode("DELIVERY_DRAFT_INVALID"),
    );
    await assert.rejects(
      sendManualDeliveryDraft(c, {
        conversationId: conv.request.id,
        viewer: adminViewer,
        orderItemId: code.itemId,
        accounts: [{ email: "a@test.local", password: "p" }],
      }),
      isCode("DELIVERY_DRAFT_INVALID"),
    );
    await assert.rejects(
      sendManualDeliveryDraft(c, {
        conversationId: conv.request.id,
        viewer: adminViewer,
        orderItemId: topup.itemId,
        codes: ["A"],
      }),
      isCode("DELIVERY_ITEM_NOT_MANUAL"),
    );

    const draft = await sendManualDeliveryDraft(c, {
      conversationId: conv.request.id,
      viewer: adminViewer,
      orderItemId: code.itemId,
      codes: ["Uno", "Dos"],
    });
    assert.equal(draft.kind, "delivery");
    assert.equal(draft.senderType, "admin");
    assert.equal(draft.orderItemId, code.itemId);
    assert.equal(draft.editable, true);
    assert.match(draft.body, /Entrega — Curso Códigos/);
    assert.match(draft.body, /Código 1: Uno/);
    assert.match(draft.body, /Código 2: Dos/);
    assert.deepEqual(draft.deliveryFields, { kind: "code_pool", codes: ["Uno", "Dos"] });

    const draftAudit = await c.query<{ after: unknown }>(
      `SELECT after FROM audit_log WHERE action = 'chat.delivery_draft_sent' AND entity_id = $1`,
      [conv.request.id],
    );
    assert.equal(draftAudit.rows.length, 1);
    assert.equal(JSON.stringify(draftAudit.rows[0].after).includes("Uno"), false);

    // Editar el mismo borrador: misma row, edited_at y body actualizados.
    const edited = await sendManualDeliveryDraft(c, {
      conversationId: conv.request.id,
      viewer: adminViewer,
      orderItemId: code.itemId,
      codes: ["Nuevo1", "Nuevo2"],
    });
    assert.equal(edited.id, draft.id);
    assert.ok(edited.editedAt);
    assert.match(edited.body, /Código 1: Nuevo1/);
    const count = await c.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM messages WHERE kind = 'delivery' AND order_item_id = $1`,
      [code.itemId],
    );
    assert.equal(count.rows[0].n, 1);

    const accountDraft = await sendManualDeliveryDraft(c, {
      conversationId: conv.request.id,
      viewer: adminViewer,
      orderItemId: account.itemId,
      accounts: [{ email: "cuenta@test.local", password: "secreta", profile: "Perfil 1" }],
    });
    assert.match(accountDraft.body, /Unidad 1 · Correo: cuenta@test\.local/);
    assert.deepEqual(accountDraft.deliveryFields, {
      kind: "account_pool",
      accounts: [{ email: "cuenta@test.local", password: "secreta", profile: "Perfil 1" }],
    });

    // Cliente ve body y deliveryFields (campos estructurados), pero no editable.
    const clientPage = await listMessagesForConversation(c, {
      conversationId: conv.request.id,
      viewer: customerViewer,
    });
    assert.equal(clientPage.items.length, 2);
    for (const item of clientPage.items) {
      assert.ok(item.deliveryFields);
      assert.equal(item.editable, false);
    }
    const adminPage = await listMessagesForConversation(c, {
      conversationId: conv.request.id,
      viewer: adminViewer,
    });
    assert.equal(adminPage.items.every((item) => item.editable === true), true);
    assert.deepEqual(
      adminPage.items.map((item) => item.deliveryFields),
      clientPage.items.map((item) => item.deliveryFields),
    );

    const context = await getManualDeliveryContext(c, {
      conversationId: conv.request.id,
      viewer: adminViewer,
    });
    assert.equal(context.orderId, orderId);
    const codeCtx = context.items.find((item) => item.orderItemId === code.itemId);
    const accountCtx = context.items.find((item) => item.orderItemId === account.itemId);
    const topupCtx = context.items.find((item) => item.orderItemId === topup.itemId);
    assert.equal(codeCtx?.manualFulfillmentType, "code_pool");
    assert.equal(codeCtx?.quantity, 2);
    assert.equal(codeCtx?.hasDraft, true);
    assert.deepEqual(codeCtx?.draft?.fields, { kind: "code_pool", codes: ["Nuevo1", "Nuevo2"] });
    assert.equal(codeCtx?.canComplete, true);
    assert.equal(accountCtx?.manualFulfillmentType, "account_pool");
    assert.equal(accountCtx?.hasDraft, true);
    assert.equal(accountCtx?.canComplete, true);
    assert.equal(topupCtx?.manualFulfillmentType, "manual_topup");
    assert.equal(topupCtx?.hasDraft, false);
    assert.equal(topupCtx?.canComplete, false);
  });
});

test("S7: completar entrega desde chat: delivery cifrado, estado pedido, cierre y sin duplicado", { skip: !hasDb }, async () => {
  const p = await pool();
  await withTestTransaction(p, async (c) => {
    const customer = await seedUser(c);
    const admin = await seedUser(c, "admin");
    const adminViewer: ChatViewer = { kind: "user", userId: admin, role: "admin" };
    const customerViewer: ChatViewer = { kind: "user", userId: customer, role: "customer" };
    const orderId = await seedUserOrder(c, customer);
    const first = await seedManualItem(c, orderId, { manualType: "code_pool", quantity: 2, title: "Item 1" });
    const second = await seedManualItem(c, orderId, { manualType: "account_pool", quantity: 1, title: "Item 2" });
    const conv = await createRequest(c, { topic: "manual_request", orderId, viewer: customerViewer });

    // Sin borrador ⇒ DELIVERY_DRAFT_MISSING.
    await assert.rejects(
      completeManualDeliveryFromChat(c, {
        conversationId: conv.request.id,
        viewer: adminViewer,
        orderItemId: first.itemId,
        ip: "203.0.113.5",
      }),
      isCode("DELIVERY_DRAFT_MISSING"),
    );
    await sendManualDeliveryDraft(c, {
      conversationId: conv.request.id,
      viewer: adminViewer,
      orderItemId: first.itemId,
      codes: ["C1", "C2"],
    });
    const done1 = await completeManualDeliveryFromChat(c, {
      conversationId: conv.request.id,
      viewer: adminViewer,
      orderItemId: first.itemId,
      ip: "203.0.113.5",
    });
    assert.equal(done1.itemId, first.itemId);
    assert.equal(done1.conversationClosed, false, "queda otro ítem awaiting_manual");

    const orderStatus = await c.query<{ status: string }>(`SELECT status FROM orders WHERE id = $1`, [orderId]);
    assert.equal(orderStatus.rows[0].status, "fulfilling");
    const item1 = await c.query<{ fulfillment_status: string }>(
      `SELECT fulfillment_status FROM order_items WHERE id = $1`,
      [first.itemId],
    );
    assert.equal(item1.rows[0].fulfillment_status, "delivered");

    // El contenido quedó cifrado en deliveries y descifra a las filas esperadas.
    const delivery = await c.query<{ content_enc: Buffer }>(
      `SELECT content_enc FROM deliveries WHERE order_item_id = $1`,
      [first.itemId],
    );
    assert.equal(delivery.rows.length, 1);
    const opened = openContent(delivery.rows[0].content_enc).value as {
      kind: string;
      fields: Array<{ label: string; value: string }>;
    };
    assert.equal(opened.kind, "manual");
    assert.deepEqual(opened.fields, [
      { label: "Código 1", value: "C1" },
      { label: "Código 2", value: "C2" },
    ]);

    // No se duplicó mensaje: sólo está el `delivery` del primer ítem.
    const convRow = await c.query<{ status: string }>(
      `SELECT status FROM conversations WHERE id = $1`,
      [conv.request.id],
    );
    assert.equal(convRow.rows[0].status, "open");
    const msgs1 = await c.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM messages WHERE conversation_id = $1`,
      [conv.request.id],
    );
    assert.equal(msgs1.rows[0].n, 1);

    // Segundo ítem: borrador + completa ⇒ pedido completed, hilo closed.
    await sendManualDeliveryDraft(c, {
      conversationId: conv.request.id,
      viewer: adminViewer,
      orderItemId: second.itemId,
      accounts: [{ email: "u@test.local", password: "pw", cutoffDate: "2027-12-31" }],
    });
    const done2 = await completeManualDeliveryFromChat(c, {
      conversationId: conv.request.id,
      viewer: adminViewer,
      orderItemId: second.itemId,
      ip: "203.0.113.5",
    });
    assert.equal(done2.conversationClosed, true);
    const order2 = await c.query<{ status: string; completed_at: Date | null }>(
      `SELECT status, completed_at FROM orders WHERE id = $1`,
      [orderId],
    );
    assert.equal(order2.rows[0].status, "completed");
    assert.ok(order2.rows[0].completed_at);
    const convClosed = await c.query<{ status: string; closed_by_type: string | null }>(
      `SELECT status, closed_by_type FROM conversations WHERE id = $1`,
      [conv.request.id],
    );
    assert.equal(convClosed.rows[0].status, "closed");
    assert.equal(convClosed.rows[0].closed_by_type, "system");
    // Sin mensaje system duplicado: 2 delivery drafts y ningún text.
    const rows = await c.query<{ kind: string; n: number }>(
      `SELECT kind, count(*)::int AS n FROM messages WHERE conversation_id = $1 GROUP BY kind ORDER BY kind`,
      [conv.request.id],
    );
    assert.deepEqual(rows.rows, [{ kind: "delivery", n: 2 }]);

    // Audit sin contenido.
    const audits = await c.query<{ action: string; after: unknown }>(
      `SELECT action, after FROM audit_log
        WHERE entity_id = ANY($1::text[])
          AND action IN ('chat.delivery_completed', 'delivery.manual')
        ORDER BY action`,
      [[conv.request.id, first.itemId, second.itemId]],
    );
    assert.equal(audits.rows.length, 4);
    for (const audit of audits.rows) {
      const text = JSON.stringify(audit.after);
      assert.equal(text.includes("C1"), false);
      assert.equal(text.includes("pw"), false);
    }

    // Reintento idempotente (aunque el hilo ya esté cerrado): DELIVERY_ALREADY_DONE.
    await assert.rejects(
      completeManualDeliveryFromChat(c, {
        conversationId: conv.request.id,
        viewer: adminViewer,
        orderItemId: second.itemId,
        ip: "203.0.113.5",
      }),
      isCode("DELIVERY_ALREADY_DONE"),
    );
    const deliveries = await c.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM deliveries WHERE order_item_id = ANY($1::uuid[])`,
      [[first.itemId, second.itemId]],
    );
    assert.equal(deliveries.rows[0].n, 2);

    // Borrador ya no editable tras entregar; contexto sin ítems awaiting.
    const page = await listMessagesForConversation(c, {
      conversationId: conv.request.id,
      viewer: adminViewer,
    });
    assert.equal(page.items.every((item) => item.editable === false), true);
    const ctx = await getManualDeliveryContext(c, {
      conversationId: conv.request.id,
      viewer: adminViewer,
    });
    assert.equal(ctx.items.length, 0);
  });
});

test("S7: no-admin no completa entregas ajenas ni de otro pedido", { skip: !hasDb }, async () => {
  const p = await pool();
  await withTestTransaction(p, async (c) => {
    const customer = await seedUser(c);
    const admin = await seedUser(c, "admin");
    const adminViewer: ChatViewer = { kind: "user", userId: admin, role: "admin" };
    const customerViewer: ChatViewer = { kind: "user", userId: customer, role: "customer" };
    const orderId = await seedUserOrder(c, customer);
    const item = await seedManualItem(c, orderId, { manualType: "code_pool", quantity: 1 });
    const conv = await createRequest(c, { topic: "manual_request", orderId, viewer: customerViewer });
    await sendManualDeliveryDraft(c, {
      conversationId: conv.request.id,
      viewer: adminViewer,
      orderItemId: item.itemId,
      codes: ["X"],
    });

    await assert.rejects(
      completeManualDeliveryFromChat(c, {
        conversationId: conv.request.id,
        viewer: customerViewer,
        orderItemId: item.itemId,
        ip: null,
      }),
      isCode("CHAT_NOT_PARTICIPANT"),
    );

    // Ítem de OTRO pedido no se puede entregar en este hilo.
    const otherOrder = await seedUserOrder(c, customer);
    const foreignItem = await seedManualItem(c, otherOrder, { manualType: "code_pool", quantity: 1 });
    await assert.rejects(
      sendManualDeliveryDraft(c, {
        conversationId: conv.request.id,
        viewer: adminViewer,
        orderItemId: foreignItem.itemId,
        codes: ["Y"],
      }),
      isCode("DELIVERY_ITEM_NOT_MANUAL"),
    );
    await assert.rejects(
      completeManualDeliveryFromChat(c, {
        conversationId: conv.request.id,
        viewer: adminViewer,
        orderItemId: foreignItem.itemId,
        ip: null,
      }),
      isCode("DELIVERY_ITEM_NOT_MANUAL"),
    );

    // Hilo distinto al manual_request (order_issue) rechaza borrador.
    const issueConv = await seedConversation(c, { userId: customer, orderId, topic: "order_issue" });
    await assert.rejects(
      sendManualDeliveryDraft(c, {
        conversationId: issueConv,
        viewer: adminViewer,
        orderItemId: item.itemId,
        codes: ["X"],
      }),
      isCode("CHAT_TOPIC_INVALID"),
    );
  });
});

test("S5: auto-cierre 24 h de general calculado al vuelo (lectura, envío, cierre y nueva solicitud)", { skip: !hasDb }, async () => {
  const p = await pool();
  const client = await p.connect();
  const email = `auto-close-${randomUUID()}@test.local`;
  const createdIds: string[] = [];
  const createdUserIds: string[] = [];
  const issueOrderId = randomUUID();
  try {
    const adminId = await seedUser(client, "admin");
    const userId = await seedUser(client);
    createdUserIds.push(adminId, userId);
    const adminViewer: ChatViewer = { kind: "user", userId: adminId, role: "admin" };

    await client.query(
      `INSERT INTO orders
         (id, guest_email, buyer_type, access_token_hash, status, price_audience, fx_rate_to_bob, subtotal, total, paid_at)
       VALUES ($1, $2, 'guest', $3, 'paid', 'client', 1, 10, 10, now())`,
      [issueOrderId, email, generateOpaqueToken().hash],
    );
    const stale = randomUUID();
    const recent = randomUUID();
    const oldIssue = randomUUID();
    const oldClosed = randomUUID();
    const noActivityStale = randomUUID();
    await client.query(
      `INSERT INTO conversations (id, topic, status, guest_email, order_id, last_message_at, created_at)
       VALUES
         ($1, 'general', 'open', $2, NULL, now() - interval '25 hours', now() - interval '30 hours'),
         ($3, 'general', 'open', $2, NULL, now() - interval '2 hours', now() - interval '30 hours'),
         ($4, 'order_issue', 'open', $2, $7, now() - interval '30 hours', now() - interval '40 hours'),
         ($5, 'general', 'closed', $2, NULL, now() - interval '30 hours', now() - interval '40 hours'),
         ($6, 'general', 'open', $2, NULL, NULL, now() - interval '25 hours')`,
      [stale, email, recent, oldIssue, oldClosed, noActivityStale, issueOrderId],
    );
    createdIds.push(stale, recent, oldIssue, oldClosed, noActivityStale);

    // Lectura al vuelo: general vencida = cerrada por sistema; el resto intacto.
    const staleDto = await getRequest(client, { conversationId: stale, viewer: adminViewer });
    assert.equal(staleDto.status, "closed");
    assert.equal(staleDto.canClose, false);
    assert.equal(staleDto.closeBlockedReason, "closed");
    const expectedClosedAt = await client.query<{ closed_at: Date }>(
      `SELECT last_message_at + interval '24 hours' AS closed_at
         FROM conversations WHERE id = $1`,
      [stale],
    );
    assert.equal(staleDto.closedAt, expectedClosedAt.rows[0]?.closed_at.toISOString());
    const staleAdmin = await getAdminConversation(client, {
      conversationId: stale,
      viewer: adminViewer,
    });
    assert.equal(staleAdmin.status, "closed");
    assert.equal(staleAdmin.closedByType, "system");
    assert.equal(staleAdmin.closedByEmail, null);

    const noActivityDto = await getRequest(client, {
      conversationId: noActivityStale,
      viewer: adminViewer,
    });
    assert.equal(noActivityDto.status, "closed");
    assert.ok(noActivityDto.closedAt);
    const recentDto = await getRequest(client, { conversationId: recent, viewer: adminViewer });
    assert.equal(recentDto.status, "open");
    assert.equal(recentDto.canClose, true);
    const oldIssueDto = await getRequest(client, { conversationId: oldIssue, viewer: adminViewer });
    assert.equal(oldIssueDto.status, "open");
    const oldClosedDto = await getRequest(client, {
      conversationId: oldClosed,
      viewer: adminViewer,
    });
    assert.equal(oldClosedDto.status, "closed");

    // Filtro y total admin usan el estado efectivo.
    const adminOpen = await listAdminRequestsPage(client, {
      viewer: adminViewer,
      limit: 50,
      filters: { status: "open", topic: "general", q: email },
    });
    assert.deepEqual(adminOpen.items.map((item) => item.id), [recent]);
    assert.equal(adminOpen.total, 1);
    const adminClosed = await listAdminRequestsPage(client, {
      viewer: adminViewer,
      limit: 50,
      filters: { status: "closed", topic: "general", q: email },
    });
    assert.deepEqual(
      adminClosed.items.map((item) => item.id).sort(),
      [stale, oldClosed, noActivityStale].sort(),
    );
    assert.equal(adminClosed.total, 3);

    // Enviar a una general vencida ⇒ cerrada (sin insertar mensajes).
    await assert.rejects(
      sendMessage(client, {
        conversationId: stale,
        viewer: adminViewer,
        body: "mensaje tardío",
      }),
      isCode("CHAT_CONVERSATION_CLOSED"),
    );
    const staleMessages = await client.query<{ total: string }>(
      `SELECT count(*)::text AS total FROM messages WHERE conversation_id = $1`,
      [stale],
    );
    assert.equal(Number(staleMessages.rows[0]?.total ?? -1), 0);

    // Cierre manual sobre una general vencida: idempotente, no sobrescribe trazado.
    const closedResult = await closeRequest(client, {
      conversationId: stale,
      viewer: adminViewer,
    });
    assert.deepEqual(closedResult, { id: stale, status: "closed" });
    const staleRaw = await client.query<{ status: string; closed_by_type: string | null }>(
      `SELECT status, closed_by_type FROM conversations WHERE id = $1`,
      [stale],
    );
    assert.equal(staleRaw.rows[0]?.status, "open");
    assert.equal(staleRaw.rows[0]?.closed_by_type, null);

    // Nueva consulta general del usuario: cierra la vencida en BD, audita y crea otra abierta.
    const staleUserConv = randomUUID();
    await client.query(
      `INSERT INTO conversations (id, user_id, topic, status, last_message_at, created_at)
       VALUES ($1, $2, 'general', 'open', now() - interval '25 hours', now() - interval '30 hours')`,
      [staleUserConv, userId],
    );
    createdIds.push(staleUserConv);
    const created = await createRequest(client, {
      topic: "general",
      viewer: { kind: "user", userId, role: "customer" },
    });
    createdIds.push(created.request.id);
    assert.notEqual(created.request.id, staleUserConv);
    assert.equal(created.request.status, "open");

    const persisted = await client.query<{
      status: string;
      closed_by_type: string | null;
      closed_at_matches: boolean;
    }>(
      `SELECT status, closed_by_type,
              closed_at = last_message_at + interval '24 hours' AS closed_at_matches
         FROM conversations WHERE id = $1`,
      [staleUserConv],
    );
    assert.equal(persisted.rows[0]?.status, "closed");
    assert.equal(persisted.rows[0]?.closed_by_type, "system");
    assert.equal(persisted.rows[0]?.closed_at_matches, true);

    const audits = await client.query<{ after: { reason?: string; via?: string } }>(
      `SELECT after FROM audit_log
        WHERE action = 'chat.conversation_closed' AND entity_id = $1`,
      [staleUserConv],
    );
    assert.equal(audits.rows.length, 1);
    assert.equal(audits.rows[0]?.after.reason, "auto_close_24h");
    assert.equal(audits.rows[0]?.after.via, "system");
  } finally {
    // audit_log es append-only: las filas de auditoría quedan.
    if (createdIds.length > 0) {
      await p.query(`DELETE FROM conversations WHERE id = ANY($1::uuid[])`, [createdIds]).catch(() => {});
    }
    await p.query(`DELETE FROM orders WHERE id = $1`, [issueOrderId]).catch(() => {});
    if (createdUserIds.length > 0) {
      await p.query(`DELETE FROM users WHERE id = ANY($1::uuid[])`, [createdUserIds]).catch(() => {});
    }
    client.release();
  }
});

test("S7: concurrencia real de complete ⇒ una sola delivery y un DELIVERY_ALREADY_DONE", { skip: !hasDb }, async () => {
  const p = await pool();
  const customer = randomUUID();
  const admin = randomUUID();
  const orderId = randomUUID();
  const productId = randomUUID();
  const variantId = randomUUID();
  const itemId = randomUUID();
  const convId = randomUUID();
  const customerViewer: ChatViewer = { kind: "user", userId: customer, role: "customer" };
  const adminViewer: ChatViewer = { kind: "user", userId: admin, role: "admin" };
  try {
    await p.query(
      `INSERT INTO users (id, email, password_hash, role) VALUES
         ($1, $2, 'x', 'customer'), ($3, $4, 'x', 'admin')`,
      [customer, `conc-c-${customer}@test.local`, admin, `conc-a-${admin}@test.local`],
    );
    await p.query(
      `INSERT INTO orders
         (id, user_id, buyer_type, access_token_hash, status, price_audience, fx_rate_to_bob, subtotal, total, paid_at)
       VALUES ($1, $2, 'customer', $3, 'paid', 'client', 1, 10, 10, now())`,
      [orderId, customer, generateOpaqueToken().hash],
    );
    await p.query(
      `INSERT INTO products (id, title, slug, status, manual_fulfillment_type)
       VALUES ($1, $2, $3, 'active', 'code_pool')`,
      [productId, `Concurrente ${productId.slice(0, 8)}`, `p-${productId}`],
    );
    await p.query(
      `INSERT INTO product_variants
         (id, product_id, name, fulfillment_type, price_mode, list_price, is_enabled)
       VALUES ($1, $2, 'v', 'manual_chat', 'fixed', 10, true)`,
      [variantId, productId],
    );
    await p.query(
      `INSERT INTO order_items
         (id, order_id, variant_id, product_title, variant_name, fulfillment_type,
          quantity, list_price, unit_price, line_total, fulfillment_status)
       VALUES ($1, $2, $3, $4, 'Variante', 'manual_chat', 1, 10, 10, 10, 'awaiting_manual')`,
      [itemId, orderId, variantId, `Concurrente ${productId.slice(0, 8)}`],
    );
    await p.query(
      `INSERT INTO conversations (id, user_id, order_id, topic, status)
       VALUES ($1, $2, $3, 'manual_request', 'open')`,
      [convId, customer, orderId],
    );
    // Borrador directo (evita rate limit y prepara el estado).
    await p.query(
      `INSERT INTO messages (conversation_id, sender_type, sender_user_id, kind, body, order_item_id, delivery_fields)
       VALUES ($1, 'admin', $2, 'delivery', 'Entrega — Concurrente\nCódigo 1: CC', $3, $4::jsonb)`,
      [convId, admin, itemId, JSON.stringify({ kind: "code_pool", codes: ["CC"] })],
    );

    const c1 = await p.connect();
    const c2 = await p.connect();
    try {
      await c1.query("BEGIN");
      await c2.query("BEGIN");
      type Outcome = { client: 1 | 2; ok: true; value: unknown } | { client: 1 | 2; ok: false; error: unknown };
      const wrap = (client: 1 | 2, promise: Promise<unknown>): Promise<Outcome> =>
        promise.then(
          (value): Outcome => ({ client, ok: true, value }),
          (error: unknown): Outcome => ({ client, ok: false, error }),
        );
      const p1 = wrap(
        1,
        completeManualDeliveryFromChat(c1, {
          conversationId: convId,
          viewer: adminViewer,
          orderItemId: itemId,
          ip: null,
        }),
      );
      const p2 = wrap(
        2,
        completeManualDeliveryFromChat(c2, {
          conversationId: convId,
          viewer: adminViewer,
          orderItemId: itemId,
          ip: null,
        }),
      );
      // El ganador toma los locks y resuelve; hay que commitear su TX para
      // que el perdedor (bloqueado en el lock) despierte y vea el ítem entregado.
      const winner = await Promise.race([p1, p2]);
      assert.equal(winner.ok, true);
      if (winner.client === 1) {
        await c1.query("COMMIT");
        const loser = await p2;
        assert.equal(loser.ok, false);
        const reason = (loser as { ok: false; error: unknown }).error;
        assert.equal(
          reason instanceof BusinessError && reason.code === "DELIVERY_ALREADY_DONE",
          true,
          String(reason),
        );
        await c2.query("ROLLBACK");
      } else {
        await c2.query("COMMIT");
        const loser = await p1;
        assert.equal(loser.ok, false);
        const reason = (loser as { ok: false; error: unknown }).error;
        assert.equal(
          reason instanceof BusinessError && reason.code === "DELIVERY_ALREADY_DONE",
          true,
          String(reason),
        );
        await c1.query("ROLLBACK");
      }
    } catch (error) {
      try {
        await c1.query("ROLLBACK");
      } catch {
        /* noop */
      }
      try {
        await c2.query("ROLLBACK");
      } catch {
        /* noop */
      }
      throw error;
    } finally {
      c1.release();
      c2.release();
    }

    const deliveries = await p.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM deliveries WHERE order_item_id = $1`,
      [itemId],
    );
    assert.equal(deliveries.rows[0].n, 1);
    const item = await p.query<{ fulfillment_status: string }>(
      `SELECT fulfillment_status FROM order_items WHERE id = $1`,
      [itemId],
    );
    assert.equal(item.rows[0].fulfillment_status, "delivered");
    const order = await p.query<{ status: string }>(`SELECT status FROM orders WHERE id = $1`, [orderId]);
    assert.equal(order.rows[0].status, "completed");
    const conv = await p.query<{ status: string }>(
      `SELECT status FROM conversations WHERE id = $1`,
      [convId],
    );
    assert.equal(conv.rows[0].status, "closed");
    const msgs = await p.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM messages WHERE conversation_id = $1`,
      [convId],
    );
    assert.equal(msgs.rows[0].n, 1, "sin mensaje duplicado");
    void customerViewer;
  } finally {
    // Cleanup ordenado por FKs (fuera de TX).
    await p.query(`DELETE FROM deliveries WHERE order_item_id = $1`, [itemId]).catch(() => {});
    await p.query(`DELETE FROM audit_log WHERE entity_id = ANY($1::text[])`, [[itemId, convId]]).catch(() => {});
    await p.query(`DELETE FROM messages WHERE conversation_id = $1`, [convId]).catch(() => {});
    await p.query(`DELETE FROM conversations WHERE id = $1`, [convId]).catch(() => {});
    await p.query(`DELETE FROM order_items WHERE id = $1`, [itemId]).catch(() => {});
    await p.query(`DELETE FROM orders WHERE id = $1`, [orderId]).catch(() => {});
    await p.query(`DELETE FROM product_variants WHERE id = $1`, [variantId]).catch(() => {});
    await p.query(`DELETE FROM products WHERE id = $1`, [productId]).catch(() => {});
    await p.query(`DELETE FROM users WHERE id = ANY($1::uuid[])`, [[customer, admin]]).catch(() => {});
  }
});

// --- precios-region-entrega-billetera-usd S8 ---------------------------------

async function seedMixedItem(
  c: PoolClient,
  orderId: string,
  kind: "immediate" | "provider",
): Promise<string> {
  let variantId: string = randomUUID();
  const type = kind === "immediate" ? "own_stock" : "provider_code";
  const slug = `mix-${randomUUID().slice(0, 8)}`;
  if (kind === "immediate") {
    const parsed = productCreateSchema.safeParse({
      title: slug,
      slug,
      manualFulfillmentType: "code_pool",
      initialVariant: { pricing: { baseUsd: "100" }, fulfillmentType: "own_stock", stockText: "MIX-1" },
    });
    assert.ok(parsed.success, "el alta acepta entrega inmediata");
    const created = await createProduct(c, parsed.data);
    variantId = (await listVariants(c, { productId: String(created.data.id) }))[0].id;
  } else {
    const productId = randomUUID();
    const providerVariantId = randomUUID();
    await c.query(`INSERT INTO products (id, title, slug, status) VALUES ($1, 'Prov', $2, 'active')`, [productId, slug]);
    await c.query(
      `INSERT INTO provider_variants (id, provider, external_price_id, cost, is_active) VALUES ($1, 'centralone', $2, 1, true)`,
      [providerVariantId, `ext-${providerVariantId}`],
    );
    await c.query(
      `INSERT INTO product_variants
         (id, product_id, name, fulfillment_type, provider_variant_id, price_mode, list_price, cost_amount, cost_currency, is_enabled)
       VALUES ($1, $2, 'v', 'provider_code', $3, 'commission', 10, 1, 'USD', true)`,
      [variantId, productId, providerVariantId],
    );
  }
  const itemId = randomUUID();
  await c.query(
    `INSERT INTO order_items
       (id, order_id, variant_id, product_title, variant_name, fulfillment_type,
        quantity, list_price, unit_price, line_total, fulfillment_status)
     SELECT $1, $2, v.id, 'Mixto', 'v', v.fulfillment_type, 1, 10, 10, 10, $4
       FROM product_variants v WHERE v.id = $3`,
    [itemId, orderId, variantId, kind === "immediate" ? "reserved" : "pending"],
  );
  if (type === "own_stock") {
    await c.query(
      `INSERT INTO stock_units (variant_id, payload_enc, content_hash, status, order_item_id, reserved_until)
       VALUES ($1, $2, $3, 'reserved', $4, now() + interval '10 minutes')`,
      [variantId, sealContent({ v: 1, fields: [{ label: "Código", value: "INMEDIATO" }] }), randomBytes(32), itemId],
    );
  }
  return itemId;
}

async function statusOf(c: PoolClient, table: "orders" | "order_items", id: string): Promise<string> {
  const sql =
    table === "orders"
      ? `SELECT status FROM orders WHERE id = $1`
      : `SELECT fulfillment_status AS status FROM order_items WHERE id = $1`;
  return (await c.query<{ status: string }>(sql, [id])).rows[0].status;
}

test("S8 mixto: lo inmediato sale solo, el chat lista y cierra únicamente los ítems manuales", { skip: !hasDb }, async () => {
  await withTestTransaction(await pool(), async (c) => {
    const customer = await seedUser(c);
    const admin = await seedUser(c, "admin");
    const viewer: ChatViewer = { kind: "user", userId: admin, role: "admin" };
    const orderId = await seedUserOrder(c, customer);
    const immediate = await seedMixedItem(c, orderId, "immediate");
    const manual = await seedManualItem(c, orderId, { manualType: "code_pool", status: "pending" });
    const topup = await seedManualItem(c, orderId, { manualType: "manual_topup", status: "pending" });

    const outcome = await consumeRelease(c, { payload: { orderId, via: "test" } });
    assert.deepEqual([outcome.delivered, outcome.awaitingManual], [1, 2]);
    assert.equal(await statusOf(c, "order_items", immediate), "delivered");
    assert.equal(await statusOf(c, "orders", orderId), "fulfilling");

    const conv = await createRequest(c, {
      topic: "manual_request",
      orderId,
      viewer: { kind: "user", userId: customer, role: "customer" },
    });
    const conversationId = conv.request.id;
    const context = await getManualDeliveryContext(c, { conversationId, viewer });
    assert.deepEqual(context.items.map((item) => item.orderItemId).sort(), [manual.itemId, topup.itemId].sort());

    await assert.rejects(
      sendManualDeliveryDraft(c, { conversationId, viewer, orderItemId: immediate, codes: ["X"] }),
      isCode("DELIVERY_ITEM_NOT_MANUAL"),
    );
    await assert.rejects(
      completeManualDeliveryFromChat(c, { conversationId, viewer, orderItemId: immediate, ip: null }),
      isCode("DELIVERY_ITEM_NOT_MANUAL"),
    );

    await sendManualDeliveryDraft(c, { conversationId, viewer, orderItemId: manual.itemId, codes: ["M-1"] });
    const done = await completeManualDeliveryFromChat(c, { conversationId, viewer, orderItemId: manual.itemId, ip: null });
    assert.equal(done.conversationClosed, false);
    assert.equal(await statusOf(c, "orders", orderId), "fulfilling");

    await deliverManual(c, {
      itemId: topup.itemId,
      actorUserId: admin,
      fields: [{ label: "Referencia de recarga", value: "R-1" }],
      manualFulfillmentType: "manual_topup",
      ip: null,
    });
    assert.equal(await statusOf(c, "orders", orderId), "completed");
    const threads = await c.query(`SELECT status FROM conversations WHERE order_id = $1`, [orderId]);
    assert.deepEqual(threads.rows, [{ status: "closed" }]);
  });
});

test("S8 mixto: un fallo de proveedor no frena lo inmediato ni lo manual", { skip: !hasDb }, async () => {
  await withTestTransaction(await pool(), async (c) => {
    const customer = await seedUser(c);
    const admin = await seedUser(c, "admin");
    const viewer: ChatViewer = { kind: "user", userId: admin, role: "admin" };
    const orderId = await seedUserOrder(c, customer);
    const provider = await seedMixedItem(c, orderId, "provider");
    const immediate = await seedMixedItem(c, orderId, "immediate");
    const manual = await seedManualItem(c, orderId, { manualType: "account_pool", status: "pending" });

    const outcome = await consumeRelease(c, { payload: { orderId, via: "test" } });
    assert.deepEqual([outcome.delivered, outcome.failed, outcome.awaitingManual], [1, 1, 1]);
    assert.equal(await statusOf(c, "order_items", provider), "failed");
    assert.equal(await statusOf(c, "order_items", immediate), "delivered");

    const conv = await createRequest(c, {
      topic: "manual_request",
      orderId,
      viewer: { kind: "user", userId: customer, role: "customer" },
    });
    const conversationId = conv.request.id;
    await sendManualDeliveryDraft(c, {
      conversationId,
      viewer,
      orderItemId: manual.itemId,
      accounts: [{ email: "a@test.local", password: "p" }],
    });
    await completeManualDeliveryFromChat(c, { conversationId, viewer, orderItemId: manual.itemId, ip: null });
    assert.equal(await statusOf(c, "orders", orderId), "fulfilling");
  });
});
