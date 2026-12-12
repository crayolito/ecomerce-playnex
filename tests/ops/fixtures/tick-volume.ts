/**
 * Fixtures de volumen para el presupuesto de los ticks (AC-OPS28).
 * Todo se inserta en bloque con `generate_series` para que 500 ítems tarden
 * milisegundos y el test mida el tick, no el fixture.
 *
 * `instrumentPool` cuenta queries reales (pool.query + client.query) sin
 * cambiar el comportamiento: el proxy delega en el pool original.
 */
import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";

export type QueryCounter = { queries: number };

export function instrumentPool(pool: Pool): { db: Pool; counter: QueryCounter } {
  const counter: QueryCounter = { queries: 0 };
  const db = new Proxy(pool, {
    get(target, prop, receiver) {
      if (prop === "query") {
        return (...args: unknown[]) => {
          counter.queries += 1;
          return (target.query as (...a: unknown[]) => unknown)(...args);
        };
      }
      if (prop === "connect") {
        return async (...args: unknown[]): Promise<PoolClient> => {
          const client = await (target.connect as (...a: unknown[]) => Promise<PoolClient>)(
            ...args,
          );
          return new Proxy(client, {
            get(clientTarget, clientProp) {
              if (clientProp === "query") {
                return (...qargs: unknown[]) => {
                  counter.queries += 1;
                  return (clientTarget.query as (...a: unknown[]) => unknown)(...qargs);
                };
              }
              const value = Reflect.get(clientTarget, clientProp, clientTarget);
              return typeof value === "function" ? value.bind(clientTarget) : value;
            },
          });
        };
      }
      const value = Reflect.get(target, prop, receiver);
      return typeof value === "function" ? value.bind(target) : value;
    },
  }) as Pool;
  return { db, counter };
}

export function instrumentClient(client: PoolClient): {
  db: PoolClient;
  counter: QueryCounter;
} {
  const counter: QueryCounter = { queries: 0 };
  const db = new Proxy(client, {
    get(target, prop) {
      if (prop === "query") {
        return (...args: unknown[]) => {
          counter.queries += 1;
          return (target.query as (...a: unknown[]) => unknown)(...args);
        };
      }
      const value = Reflect.get(target, prop, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  }) as PoolClient;
  return { db, counter };
}

async function bulkJobs(
  pool: Pool,
  input: { queue: string; type: string; count: number; prefix: string; payload: string },
): Promise<void> {
  await pool.query(
    `INSERT INTO jobs (queue, type, payload, status, run_at, attempts, max_attempts, dedup_key)
     SELECT $1, $2, ${input.payload}, 'pending', now(), 0, 8,
            $3 || ':' || g::text
     FROM generate_series(1, $4) AS g`,
    [input.queue, input.type, input.prefix, input.count],
  );
}

export async function seedEmailJobs(pool: Pool, prefix: string, count = 500): Promise<void> {
  await bulkJobs(pool, {
    queue: "email",
    type: "pagos.refund_state",
    count,
    prefix,
    payload: `jsonb_build_object('template','pagos.refund_state','to','cliente@test.local','refundId','${randomUUID()}','status','done')`,
  });
}

export async function seedExpireJobs(pool: Pool, prefix: string, count = 500): Promise<void> {
  await bulkJobs(pool, {
    queue: "checkout",
    type: "order.expire",
    count,
    prefix,
    payload: `jsonb_build_object('orderId', gen_random_uuid())`,
  });
}

export async function seedReleaseJobs(pool: Pool, prefix: string, count = 500): Promise<void> {
  await bulkJobs(pool, {
    queue: "fulfillment",
    type: "order.release",
    count,
    prefix,
    payload: `jsonb_build_object('orderId', gen_random_uuid())`,
  });
}

export async function seedPostPaymentJobs(
  pool: Pool,
  prefix: string,
  count = 500,
): Promise<void> {
  await bulkJobs(pool, {
    queue: "post_payment",
    type: "order.paid",
    count,
    prefix,
    payload: `jsonb_build_object('orderId', gen_random_uuid())`,
  });
}

export async function purgeOrderedJobs(pool: Pool, prefix: string): Promise<void> {
  await pool.query(`DELETE FROM jobs WHERE dedup_key LIKE $1`, [`${prefix}:%`]);
}

export type ProviderBacklog = {
  provider: string;
  productId: string;
  providerVariantId: string;
  variantId: string;
  userId: string;
  orderId: string;
};

/**
 * 500 intents reclamables de un proveedor propio de test: producto, vínculo,
 * pedido, 500 items y 500 `provider_orders` con `next_retry_at = now()`.
 * La cuenta queda habilitada con saldo para que el create no se difiera.
 */
export async function seedProviderBacklog(
  pool: Pool,
  input: { provider: string; count?: number },
): Promise<ProviderBacklog> {
  const count = input.count ?? 500;
  const provider = input.provider;
  const productId = randomUUID();
  const providerVariantId = randomUUID();
  const variantId = randomUUID();
  const userId = randomUUID();
  const orderId = randomUUID();

  await pool.query(
    `INSERT INTO products (id, title, slug, status) VALUES ($1, $2, $3, 'active')`,
    [productId, `Vol ${productId}`, `vol-${productId}`],
  );
  await pool.query(
    `INSERT INTO provider_variants (id, provider, external_price_id, cost, is_active)
     VALUES ($1, $2, '1001', 1, true)`,
    [providerVariantId, provider],
  );
  await pool.query(
    `INSERT INTO product_variants
       (id, product_id, name, fulfillment_type, provider_variant_id, price_mode,
        list_price, cost_amount, cost_currency, is_enabled)
     VALUES ($1, $2, 'v', 'provider_code', $3, 'commission', 10, 1, 'USD', true)`,
    [variantId, productId, providerVariantId],
  );
  await pool.query(`INSERT INTO users (id, email, password_hash) VALUES ($1, $2, 'x')`, [
    userId,
    `vol-${userId}@test.local`,
  ]);
  await pool.query(
    `INSERT INTO orders
       (id, user_id, buyer_type, status, price_audience, fx_rate_to_bob, subtotal, total, paid_at)
     VALUES ($1, $2, 'customer', 'paid', 'client', 1, $3, $3, now())`,
    [orderId, userId, count * 10],
  );
  await pool.query(
    `INSERT INTO provider_accounts
       (provider, display_name, enabled, cost_currency, balance_amount, idempotency_window_seconds)
     VALUES ($1, 'Volumen test', true, 'USD', 1000000, NULL)
     ON CONFLICT (provider) DO UPDATE SET enabled = true, balance_amount = 1000000`,
    [provider],
  );

  await pool.query(
    `WITH items AS (
       INSERT INTO order_items
         (id, order_id, variant_id, product_title, variant_name, fulfillment_type,
          quantity, list_price, unit_price, line_total, fulfillment_status)
       SELECT gen_random_uuid(), $1, $2, 'Producto', 'Variante', 'provider_code',
              1, 10, 10, 10, 'pending'
       FROM generate_series(1, $3)
       RETURNING id
     )
     INSERT INTO provider_orders (order_item_id, provider, idempotency_key, status, next_retry_at)
     SELECT id, $4, id::text || '-1', 'pending', now() FROM items`,
    [orderId, variantId, count, provider],
  );

  return { provider, productId, providerVariantId, variantId, userId, orderId };
}

export async function cleanupProviderBacklog(
  pool: Pool,
  seed: ProviderBacklog,
): Promise<void> {
  await pool.query(`DELETE FROM provider_orders WHERE provider = $1`, [seed.provider]);
  await pool.query(`DELETE FROM order_items WHERE order_id = $1`, [seed.orderId]);
  await pool.query(`DELETE FROM orders WHERE id = $1`, [seed.orderId]);
  await pool.query(`DELETE FROM users WHERE id = $1`, [seed.userId]);
  await pool.query(`DELETE FROM product_variants WHERE id = $1`, [seed.variantId]);
  await pool.query(`DELETE FROM provider_variants WHERE id = $1`, [seed.providerVariantId]);
  await pool.query(`DELETE FROM products WHERE id = $1`, [seed.productId]);
  await pool.query(`DELETE FROM provider_accounts WHERE provider = $1`, [seed.provider]);
}

/** Cliente falso del proveedor: cuenta llamadas y simula caída (timeout). */
export function failingWorkClient(): {
  client: {
    kind: "zonamovie";
    client: {
      lines: () => Promise<never>;
      line: () => Promise<never>;
      createLine: () => Promise<{
        ok: false;
        kind: "timeout";
        status: null;
        detail: null;
        retryAfterMs: null;
      }>;
    };
    probe: () => Promise<boolean>;
  };
  calls: { createLine: number; probe: number };
} {
  const calls = { createLine: 0, probe: 0 };
  return {
    calls,
    client: {
      kind: "zonamovie",
      client: {
        lines: async () => {
          throw new Error("no usado");
        },
        line: async () => {
          throw new Error("no usado");
        },
        createLine: async () => {
          calls.createLine += 1;
          return { ok: false, kind: "timeout", status: null, detail: null, retryAfterMs: null };
        },
      },
      probe: async () => {
        calls.probe += 1;
        return false;
      },
    },
  };
}

export function stopwatch(): () => number {
  const start = performance.now();
  return () => performance.now() - start;
}
