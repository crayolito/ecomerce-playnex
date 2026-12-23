import "server-only";
import { ORDER_NOT_FOUND, VALIDATION_FAILED } from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import type { SessionDTO } from "../../../lib/session/types";
import type { StoreCurrency } from "../../../lib/currency/store-currency";
import { resolveOrderDisplayMoney } from "../../../lib/currency/order-display";
import {
  generateOpaqueToken,
  hashOpaqueToken,
  verifyOpaqueToken,
} from "../../../lib/tokens/opaque-token";
import type { Queryable } from "../../product-detail/lib/price-fx";

export type OrderAccessView = {
  orderId: string;
  publicCode: string;
  status: string;
  currency: string;
  total: string;
  priceAudience: string;
  fxRateToBob: string;
  expiresAt: string | null;
  guestEmail: string | null;
  userId: string | null;
  updatedAt: string;
};

const ALLOWLIST = [
  "id",
  "public_code",
  "status",
  "currency",
  "total",
  "price_audience",
  "fx_rate_to_bob",
  "expires_at",
  "guest_email",
  "user_id",
  "updated_at",
] as const;

function asHashBuffer(value: unknown): Buffer | null {
  if (!(value instanceof Uint8Array)) return null;
  // Copiar el Buffer/typed-array preserva los bytes y evita un branch redundante:
  // `Buffer.from(buffer)` y `buffer` son indistinguibles para verifyOpaqueToken.
  return Buffer.from(value);
}

/**
 * Comparación timing-safe del plaintext contra el hash almacenado.
 * Fallo → siempre ORDER_NOT_FOUND (sin filtrar existencia).
 */
export function assertAccessTokenMatchesHash(
  plaintextToken: string,
  storedHash: Buffer,
): void {
  if (!verifyOpaqueToken(plaintextToken, storedHash)) {
    throw new BusinessError(ORDER_NOT_FOUND);
  }
}

/** TTL del enlace de correo del invitado (`order_access_tokens`, spec D3). */
export const EMAIL_DELIVERY_TOKEN_TTL_DAYS = 30;

/** Único `purpose` permitido por el CHECK de la tabla (0023). */
const EMAIL_DELIVERY_TOKEN_PURPOSE = "email_delivery";

/** Purga acotada por corrida: nunca un DELETE sin tope sobre la tabla. */
const DEFAULT_PURGE_LIMIT = 200;
const MAX_PURGE_LIMIT = 1_000;

const TTL_MS = EMAIL_DELIVERY_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1_000;

/**
 * Emite el token opaco del enlace de correo del invitado y persiste SOLO su
 * `sha256` (32 bytes) en `order_access_tokens`. Devuelve el plaintext porque el
 * llamador lo interpola en la URL del correo; nunca se guarda ni se loguea.
 */
export async function issueEmailDeliveryToken(
  db: Queryable,
  input: { orderId: string; now?: Date },
): Promise<{ plaintext: string; expiresAt: Date }> {
  const now = input.now ?? new Date();
  const expiresAt = new Date(now.getTime() + TTL_MS);
  const { plaintext, hash } = generateOpaqueToken();
  await db.query(
    `INSERT INTO order_access_tokens
       (order_id, token_hash, purpose, expires_at, created_at)
     VALUES ($1, $2, $3, $4::timestamptz, $5::timestamptz)`,
    [
      input.orderId,
      hash,
      EMAIL_DELIVERY_TOKEN_PURPOSE,
      expiresAt.toISOString(),
      now.toISOString(),
    ],
  );
  return { plaintext, expiresAt };
}

/**
 * Resuelve el token de correo exigiendo `purpose`, no revocado y vigente.
 * `null` para cualquier falla (desconocido, expirado, revocado): el caller
 * decide el código uniforme. La comparación final es timing-safe.
 */
export async function resolveEmailDeliveryToken(
  db: Queryable,
  plaintext: string,
  now: Date = new Date(),
): Promise<{ orderId: string } | null> {
  if (!plaintext || plaintext.length > 256) return null;
  const result = await db.query<{ order_id: string; token_hash: Buffer }>(
    `SELECT order_id, token_hash
     FROM order_access_tokens
     WHERE token_hash = $1
       AND purpose = $2
       AND revoked_at IS NULL
       AND expires_at > $3::timestamptz
     LIMIT 1`,
    [hashOpaqueToken(plaintext), EMAIL_DELIVERY_TOKEN_PURPOSE, now.toISOString()],
  );
  const row = result.rows[0];
  if (!row) return null;
  const stored = asHashBuffer(row.token_hash);
  // Guarda de tipo redundante con verifyOpaqueToken (que ya rechaza null):
  // la mutación "siempre null" es equivalente a este 404 y la cubren los tests.
  // Stryker disable next-line ConditionalExpression
  if (!stored) return null;
  if (!verifyOpaqueToken(plaintext, stored)) return null;
  return { orderId: row.order_id };
}

/**
 * Limpieza acotada de tokens vencidos hace más de 30 días (o revocados hace
 * más de 30 días). Indexada por `ix_order_access_tokens_expiry`; el `LIMIT`
 * evita una transacción larga. No toca tokens vigentes ni pedidos.
 */
export async function purgeExpiredOrderAccessTokens(
  db: Queryable,
  input: { now: Date; limit?: number },
): Promise<number> {
  const requested = input.limit ?? DEFAULT_PURGE_LIMIT;
  const limit = Math.min(Math.max(requested, 1), MAX_PURGE_LIMIT);
  const cutoff = new Date(input.now.getTime() - TTL_MS);
  const result = await db.query(
    `DELETE FROM order_access_tokens
     WHERE id IN (
       SELECT id
       FROM order_access_tokens
       WHERE expires_at < $1::timestamptz
          OR (revoked_at IS NOT NULL AND revoked_at < $1::timestamptz)
       ORDER BY expires_at ASC
       LIMIT $2
     )`,
    [cutoff.toISOString(), limit],
  );
  return result.rowCount ?? 0;
}

type OrderAccessRow = {
  id: string;
  public_code: string;
  status: string;
  currency: string;
  total: string;
  price_audience: string;
  fx_rate_to_bob: string;
  expires_at: Date | null;
  guest_email: string | null;
  user_id: string | null;
  updated_at: Date;
  access_token_hash: Buffer | null;
};

const SELECT_ORDER_ACCESS = `SELECT ${ALLOWLIST.join(", ")}, access_token_hash
FROM orders`;

async function loadOrderByTokenHash(
  db: Queryable,
  tokenHash: Buffer,
): Promise<OrderAccessRow | null> {
  const result = await db.query<OrderAccessRow>(
    `${SELECT_ORDER_ACCESS}
     WHERE access_token_hash = $1
     LIMIT 1`,
    [tokenHash],
  );
  return result.rows[0] ?? null;
}

async function loadOrderById(
  db: Queryable,
  orderId: string,
): Promise<OrderAccessRow | null> {
  const result = await db.query<OrderAccessRow>(
    `${SELECT_ORDER_ACCESS}
     WHERE id = $1
     LIMIT 1`,
    [orderId],
  );
  return result.rows[0] ?? null;
}

function toOrderAccessView(row: OrderAccessRow): OrderAccessView {
  return {
    orderId: row.id,
    publicCode: row.public_code,
    status: row.status,
    currency: row.currency,
    total: row.total,
    priceAudience: row.price_audience,
    fxRateToBob: row.fx_rate_to_bob,
    expiresAt: row.expires_at ? row.expires_at.toISOString() : null,
    guestEmail: row.guest_email,
    userId: row.user_id,
    updatedAt: row.updated_at.toISOString(),
  };
}

/**
 * Resuelve el pedido por el token del checkout; si no matchea, por el token de
 * correo del invitado (AC-EM-18). Toda falla es `ORDER_NOT_FOUND` (404 uniforme),
 * sin distinguir "no existe" de "de otro pedido".
 */
export async function getOrderByAccessToken(
  db: Queryable,
  plaintextToken: string,
): Promise<OrderAccessView> {
  if (!plaintextToken || plaintextToken.length > 256) {
    throw new BusinessError(ORDER_NOT_FOUND);
  }
  const byOrderToken = await loadOrderByTokenHash(
    db,
    hashOpaqueToken(plaintextToken),
  );
  if (byOrderToken) {
    const stored = asHashBuffer(byOrderToken.access_token_hash);
    // Mismo código si el hash no verifica (sin filtrar existencia).
    // Stryker disable next-line ConditionalExpression,CallExpression: sin hash, `assertAccessTokenMatchesHash` lanza el mismo ORDER_NOT_FOUND; el guard solo estrecha tipos.
    if (!stored) throw new BusinessError(ORDER_NOT_FOUND);
    assertAccessTokenMatchesHash(plaintextToken, stored);
    return toOrderAccessView(byOrderToken);
  }

  const emailToken = await resolveEmailDeliveryToken(db, plaintextToken);
  const byEmailToken = emailToken
    ? await loadOrderById(db, emailToken.orderId)
    : null;
  if (!byEmailToken) throw new BusinessError(ORDER_NOT_FOUND);
  return toOrderAccessView(byEmailToken);
}

/** Poll: misma allowlist; el caller aplica RL. */
export async function pollOrderByAccessToken(
  db: Queryable,
  plaintextToken: string,
): Promise<OrderAccessView> {
  return getOrderByAccessToken(db, plaintextToken);
}

export type RecoverOrderRow = {
  publicCode: string;
  status: string;
  total: string;
  currency: string;
  displayTotal: string;
  displayCurrency: StoreCurrency;
  createdAt: string;
};

/**
 * Recover genérico: siempre lista (posiblemente vacía) — no filtra existencia de email.
 * Turnstile + RL viven en el caller.
 */
export async function recoverOrdersByGuestEmail(
  db: Queryable,
  guestEmail: string,
  viewCurrency?: StoreCurrency,
): Promise<RecoverOrderRow[]> {
  const email = guestEmail.trim().toLowerCase();
  if (!email || !email.includes("@")) throw new BusinessError(VALIDATION_FAILED);
  const result = await db.query<{
    public_code: string;
    status: string;
    total: string;
    currency: string;
    fx_rate_to_bob: string | null;
    created_at: Date;
  }>(
    `SELECT public_code, status, total::text, currency, fx_rate_to_bob::text AS fx_rate_to_bob, created_at
     FROM orders
     WHERE guest_email = $1
     ORDER BY created_at DESC
     LIMIT 10`,
    [email],
  );
  return result.rows.map((row) => {
    const orderCurrency = row.currency === "USD" ? "USD" : "BOB";
    const display = resolveOrderDisplayMoney({
      amount: row.total,
      orderCurrency,
      fxRateToBob: row.fx_rate_to_bob,
      viewCurrency: viewCurrency ?? orderCurrency,
    });
    return {
      publicCode: row.public_code,
      status: row.status,
      total: row.total,
      currency: row.currency,
      displayTotal: display.amount,
      displayCurrency: display.currency,
      createdAt: row.created_at.toISOString(),
    };
  });
}

/**
 * Claim order_issue: crea conversación abierta única (índice parcial 0004).
 */
export async function claimOrderIssue(input: {
  db: Queryable;
  orderId: string;
  session: SessionDTO | null;
  guestEmail?: string | null;
}): Promise<{ conversationId: string }> {
  const order = await input.db.query<{
    id: string;
    user_id: string | null;
    guest_email: string | null;
  }>(`SELECT id, user_id, guest_email FROM orders WHERE id = $1`, [
    input.orderId,
  ]);
  if (!order.rows[0]) throw new BusinessError(ORDER_NOT_FOUND);

  const row = order.rows[0];
  if (input.session) {
    if (row.user_id !== input.session.userId) {
      throw new BusinessError(ORDER_NOT_FOUND);
    }
  } else {
    const email = (input.guestEmail ?? "").trim().toLowerCase();
    const orderEmail = (row.guest_email ?? "").trim().toLowerCase();
    if (!email || email !== orderEmail) {
      throw new BusinessError(ORDER_NOT_FOUND);
    }
  }

  const existing = await input.db.query<{ id: string }>(
    `SELECT id FROM conversations
     WHERE order_id = $1 AND topic = 'order_issue' AND status = 'open'
     LIMIT 1`,
    [input.orderId],
  );
  if (existing.rows[0]) {
    return { conversationId: existing.rows[0].id };
  }

  try {
    const inserted = await input.db.query<{ id: string }>(
      `INSERT INTO conversations (user_id, guest_email, topic, order_id, status)
       VALUES ($1, $2, 'order_issue', $3, 'open')
       RETURNING id`,
      [
        input.session?.userId ?? null,
        input.session ? null : row.guest_email,
        input.orderId,
      ],
    );
    return { conversationId: inserted.rows[0].id };
  } catch (err) {
    const code =
      err && typeof err === "object" && "code" in err
        ? String((err as { code: unknown }).code)
        : "";
    if (code !== "23505") throw err;
    const again = await input.db.query<{ id: string }>(
      `SELECT id FROM conversations
       WHERE order_id = $1 AND topic = 'order_issue' AND status = 'open'
       LIMIT 1`,
      [input.orderId],
    );
    if (!again.rows[0]) throw new BusinessError(ORDER_NOT_FOUND);
    return { conversationId: again.rows[0].id };
  }
}

/**
 * Link guest order → user. La sesión autenticada es suficiente: verificar el
 * correo ya no bloquea la compra ni la vinculación del pedido.
 */
export async function linkGuestOrderToUser(input: {
  db: Queryable;
  orderId: string;
  session: SessionDTO;
}): Promise<void> {
  const updated = await input.db.query<{ id: string }>(
    `UPDATE orders
     SET user_id = $2,
         buyer_type = CASE WHEN $3 = 'reseller' THEN 'reseller' ELSE 'customer' END,
         guest_email = NULL,
         updated_at = now()
     WHERE id = $1
       AND buyer_type = 'guest'
       AND user_id IS NULL
     RETURNING id`,
    [input.orderId, input.session.userId, input.session.role],
  );
  if (!updated.rows[0]) throw new BusinessError(ORDER_NOT_FOUND);
}
