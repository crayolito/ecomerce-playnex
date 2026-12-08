import "server-only";
import type { Queryable } from "../../product-detail/lib/price-fx";

/** Columnas mínimas del pedido que consume el gate (sin PII adicional). */
export type OrderRow = {
  id: string;
  status: string;
  currency: "BOB" | "USD";
  total: string;
  fx_rate_to_bob: string;
  user_id: string | null;
  guest_email: string | null;
  /** Correo del comprador: `guest_email` o el de la cuenta (solo para el check de dominio). */
  buyer_email: string | null;
  created_ip: string | null;
  created_at: string;
};

/**
 * Bloquea el pedido para la TX-Assess (AC-G4: `FOR UPDATE` del pedido).
 * Devuelve null si el pedido no existe.
 */
export async function lockOrder(
  db: Queryable,
  orderId: string,
): Promise<OrderRow | null> {
  const result = await db.query<OrderRow>(
    `SELECT o.id, o.status, o.currency, o.total::text AS total,
            o.fx_rate_to_bob::text AS fx_rate_to_bob,
            o.user_id, o.guest_email::text AS guest_email,
            COALESCE(o.guest_email::text, u.email::text) AS buyer_email,
            o.created_ip::text AS created_ip,
            o.created_at::text AS created_at
     FROM orders o
     LEFT JOIN users u ON u.id = o.user_id
     WHERE o.id = $1
     FOR UPDATE OF o`,
    [orderId],
  );
  return result.rows[0] ?? null;
}

/** Código del método del pago asociado al pedido (el evento trae paymentId). */
export async function loadPaymentMethod(
  db: Queryable,
  input: { orderId: string; paymentId: string | null },
): Promise<string | null> {
  const result = input.paymentId
    ? await db.query<{ method_code: string }>(
        `SELECT method_code FROM payments WHERE id = $1 AND order_id = $2`,
        [input.paymentId, input.orderId],
      )
    : await db.query<{ method_code: string }>(
        `SELECT method_code FROM payments
         WHERE order_id = $1
         ORDER BY created_at DESC
         LIMIT 1`,
        [input.orderId],
      );
  return result.rows[0]?.method_code ?? null;
}

export type SignalFacts = {
  /** null = sin dato (guest sin cuenta): no dispara señales de antigüedad. */
  accountAgeHours: number | null;
  priorPaidLikeCount: number;
  recentOrdersInWindow: number;
};

/**
 * Historial por comprador (AC-S8): guest por `guest_email`; cuenta por `user_id`
 * + pedidos guest previos con el email de la cuenta.
 */
export async function loadSignalFacts(
  db: Queryable,
  input: {
    orderId: string;
    userId: string | null;
    guestEmail: string | null;
    orderCreatedAt: string;
    burstWindowMinutes: number;
    now: Date;
  },
): Promise<SignalFacts> {
  const windowStart = new Date(
    input.now.getTime() - input.burstWindowMinutes * 60_000,
  ).toISOString();

  let accountAgeHours: number | null = null;
  if (input.userId) {
    const user = await db.query<{ age_hours: number | null }>(
      `SELECT floor(extract(epoch FROM ($2::timestamptz - created_at)) / 3600)::int AS age_hours
       FROM users WHERE id = $1`,
      [input.userId, input.now.toISOString()],
    );
    accountAgeHours = user.rows[0]?.age_hours ?? null;
  } else if (input.guestEmail) {
    const first = await db.query<{ age_hours: number | null }>(
      `SELECT floor(extract(epoch FROM ($2::timestamptz - min(created_at))) / 3600)::int AS age_hours
       FROM orders WHERE guest_email = $1`,
      [input.guestEmail, input.now.toISOString()],
    );
    accountAgeHours = first.rows[0]?.age_hours ?? null;
  }

  const identity = `(($1::uuid IS NOT NULL AND o.user_id = $1::uuid)
     OR ($2::citext IS NOT NULL AND o.guest_email = $2::citext))`;

  const prior = await db.query<{ n: number }>(
    `SELECT count(*)::int AS n
     FROM orders o
     WHERE ${identity}
       AND o.id <> $3::uuid
       AND o.status IN ('paid', 'fulfilling', 'completed')`,
    [input.userId, input.guestEmail, input.orderId],
  );

  const recent = await db.query<{ n: number }>(
    `SELECT count(*)::int AS n
     FROM orders o
     WHERE ${identity}
       AND o.status <> 'expired'
       AND o.created_at >= $3::timestamptz`,
    [input.userId, input.guestEmail, windowStart],
  );

  return {
    accountAgeHours,
    priorPaidLikeCount: prior.rows[0]?.n ?? 0,
    recentOrdersInWindow: recent.rows[0]?.n ?? 0,
  };
}
