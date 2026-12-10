import "server-only";
import {
  EMAIL_NOT_VERIFIED,
  ORDER_NOT_FOUND,
  VALIDATION_FAILED,
} from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import type { SessionDTO } from "../../../lib/session/types";
import {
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
  if (Buffer.isBuffer(value)) return value;
  if (value instanceof Uint8Array) return Buffer.from(value);
  return null;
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

export async function getOrderByAccessToken(
  db: Queryable,
  plaintextToken: string,
): Promise<OrderAccessView> {
  if (!plaintextToken || plaintextToken.length > 256) {
    throw new BusinessError(ORDER_NOT_FOUND);
  }
  const hash = hashOpaqueToken(plaintextToken);
  const result = await db.query<{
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
    access_token_hash: Buffer;
  }>(
    `SELECT ${ALLOWLIST.join(", ")}, access_token_hash
     FROM orders
     WHERE access_token_hash = $1
     LIMIT 1`,
    [hash],
  );
  const row = result.rows[0];
  const stored = row ? asHashBuffer(row.access_token_hash) : null;
  // Mismo código si no existe o el hash no verifica (sin filtrar existencia).
  if (!row || !stored) throw new BusinessError(ORDER_NOT_FOUND);
  assertAccessTokenMatchesHash(plaintextToken, stored);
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
  createdAt: string;
};

/**
 * Recover genérico: siempre lista (posiblemente vacía) — no filtra existencia de email.
 * Turnstile + RL viven en el caller.
 */
export async function recoverOrdersByGuestEmail(
  db: Queryable,
  guestEmail: string,
): Promise<RecoverOrderRow[]> {
  const email = guestEmail.trim().toLowerCase();
  if (!email || !email.includes("@")) throw new BusinessError(VALIDATION_FAILED);
  const result = await db.query<{
    public_code: string;
    status: string;
    total: string;
    currency: string;
    created_at: Date;
  }>(
    `SELECT public_code, status, total::text, currency, created_at
     FROM orders
     WHERE guest_email = $1
     ORDER BY created_at DESC
     LIMIT 10`,
    [email],
  );
  return result.rows.map((row) => ({
    publicCode: row.public_code,
    status: row.status,
    total: row.total,
    currency: row.currency,
    createdAt: row.created_at.toISOString(),
  }));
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
 * Link guest order → user. EMAIL_NOT_VERIFIED si Acceso aún no expone verified flag.
 * Hoy: exige sesión; verificación de email = diferido Acceso → falla tipada.
 */
export async function linkGuestOrderToUser(input: {
  db: Queryable;
  orderId: string;
  session: SessionDTO;
  emailVerified: boolean;
}): Promise<void> {
  if (!input.emailVerified) {
    throw new BusinessError(EMAIL_NOT_VERIFIED);
  }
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
