#!/usr/bin/env node
/**
 * SEMBRADO + EXPLAIN de la auditoría (G).
 *
 * - Siembra en la BD de auditoría (`playnex_aud_test`) 100.000 pedidos,
 *   1.000 variantes propias, 50.000 unidades de stock y 1.000 espejo de
 *   proveedor, con un marcador `audit-seed*` para poder identificarlos.
 * - No borra ni reemplaza nada: si el marcador ya existe, no vuelve a sembrar.
 * - Corre `EXPLAIN (ANALYZE, BUFFERS)` de las listas reales del Admin, de
 *   Cuenta y del espejo de proveedores, e imprime un resumen (sin datos).
 *
 * Uso:
 *   node scripts/audit-seed-explain.mjs            # siembra (si falta) + explain
 *   node scripts/audit-seed-explain.mjs --explain  # solo explain
 *
 * DSN: `DATABASE_URL_TEST` (exportada) o `reports/mutation/local-pg.env`.
 * Nunca imprime credenciales ni filas.
 */
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Pool } from "pg";

const ROOT = resolve(process.cwd());
const TARGET = { orders: 100_000, variants: 1_000, units: 50_000, mirror: 1_000 };
const MARKER_EMAIL_PREFIX = "audit-seed+";
const MARKER_SLUG_PREFIX = "audit-seed-";

function dsnFromEnvFile() {
  const file = resolve(ROOT, "reports/mutation/local-pg.env");
  if (!existsSync(file)) return null;
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const match = /^\s*DATABASE_URL_TEST\s*=\s*(.+)$/.exec(line);
    if (match) return match[1].trim().replace(/^["']|["']$/g, "");
  }
  return null;
}

const dsn = process.env.DATABASE_URL_TEST ?? dsnFromEnvFile();
if (!dsn) {
  console.error("Falta DATABASE_URL_TEST (exportada o en reports/mutation/local-pg.env).");
  process.exit(1);
}

/** Solo el destino del DSN, nunca credenciales. */
const host = (() => {
  try {
    const url = new URL(dsn);
    return `${url.hostname}:${url.port || "5432"}${url.pathname}`;
  } catch {
    return "dsn-ilegible";
  }
})();

const pool = new Pool({ connectionString: dsn, max: 2 });

async function must(query, params) {
  return pool.query(query, params);
}

async function seeded() {
  const [products, orders, mirror] = await Promise.all([
    must(`SELECT count(*)::int AS n FROM products WHERE slug LIKE $1`, [`${MARKER_SLUG_PREFIX}%`]),
    must(`SELECT count(*)::int AS n FROM orders WHERE guest_email::text LIKE $1`, [`${MARKER_EMAIL_PREFIX}%`]),
    must(`SELECT count(*)::int AS n FROM provider_variants WHERE external_price_id LIKE 'audit-seed-plan-%'`),
  ]);
  return {
    products: products.rows[0].n,
    orders: orders.rows[0].n,
    mirror: mirror.rows[0].n,
  };
}

async function seed() {
  const current = await seeded();
  const missingOrders = Math.max(0, TARGET.orders - current.orders);
  console.log(`sembrado actual: products=${current.products} orders=${current.orders} mirror=${current.mirror}`);
  if (missingOrders === 0 && current.products >= 100 && current.mirror >= TARGET.mirror) {
    console.log("marcador ya presente: no se vuelve a sembrar.");
    return;
  }

  console.log("1/6 productos + variantes (100 × 10)…");
  await must(
    `INSERT INTO products (title, slug, description, status)
     SELECT 'Audit seed ' || n, $1 || n, 'fila de benchmark (auditoría)', 'hidden'
     FROM generate_series(1, 100) AS n
     WHERE NOT EXISTS (SELECT 1 FROM products p WHERE p.slug = $1 || n)`,
    [MARKER_SLUG_PREFIX],
  );
  await must(
    `INSERT INTO product_variants
       (product_id, name, fulfillment_type, price_mode, list_price, is_enabled,
        price_client_bob_mode, price_client_bob_amount)
     SELECT p.id, 'Variante audit ' || v, 'own_stock', 'fixed', 100, true, 'manual', 100
     FROM products p
     CROSS JOIN generate_series(1, 10) AS v
     WHERE p.slug LIKE $1
       AND NOT EXISTS (
         SELECT 1 FROM product_variants pv
         WHERE pv.product_id = p.id AND pv.name = 'Variante audit ' || v
       )`,
    [`${MARKER_SLUG_PREFIX}%`],
  );
  const variantCount = await must(
    `SELECT count(*)::int AS n FROM product_variants pv
     JOIN products p ON p.id = pv.product_id WHERE p.slug LIKE $1`,
    [`${MARKER_SLUG_PREFIX}%`],
  );
  console.log(`   variantes propias: ${variantCount.rows[0].n}`);

  console.log("2/6 usuario de benchmark…");
  await must(
    `INSERT INTO users (email, password_hash, full_name, role, status)
     VALUES ($1, 'audit-seed', 'Audit Seed', 'customer', 'active')
     ON CONFLICT DO NOTHING`,
    ["audit-seed-user@example.test"],
  );
  const user = await must(`SELECT id FROM users WHERE email = $1 LIMIT 1`, ["audit-seed-user@example.test"]);
  const userId = user.rows[0]?.id ?? null;

  console.log(`3/6 pedidos (${missingOrders}) + ítems…`);
  if (missingOrders > 0) {
    const started = Date.now();
    await must(
      `WITH variants AS (
         SELECT array_agg(pv.id ORDER BY pv.id) AS ids
         FROM product_variants pv JOIN products p ON p.id = pv.product_id
         WHERE p.slug LIKE $2
       )
       INSERT INTO orders
         (user_id, guest_email, buyer_type, status, needs_attention, currency, subtotal,
          discount_total, total, paid_at, price_audience, fx_rate_to_bob, created_at)
       SELECT
         CASE WHEN n % 1000 = 0 THEN $1::uuid END,
         CASE WHEN n % 1000 = 0 THEN NULL ELSE ($3 || n || '@example.test')::citext END,
         CASE WHEN n % 1000 = 0 THEN 'customer' ELSE 'guest' END,
         (ARRAY['paid','completed','fulfilling','pending_payment','expired'])[1 + (n % 5)],
         (n % 97 = 0),
         (ARRAY['BOB','USD'])[1 + (n % 2)]::bpchar,
         100, 0, 100,
         CASE WHEN n % 5 IN (0,1,2) THEN now() - (n || ' minutes')::interval END,
         (ARRAY['client','reseller'])[1 + (n % 2)],
         6.96,
         now() - (n || ' minutes')::interval
       FROM generate_series(1, $4::int) AS n, variants
       WHERE NOT EXISTS (
         SELECT 1 FROM orders o WHERE o.guest_email::text = $3 || n || '@example.test'
       )`,
      [userId, `${MARKER_SLUG_PREFIX}%`, MARKER_EMAIL_PREFIX, missingOrders],
    );
    const inserted = await must(
      `SELECT id FROM orders WHERE guest_email::text LIKE $1 ORDER BY created_at DESC`,
      [`${MARKER_EMAIL_PREFIX}%`],
    );
    console.log(`   pedidos: ${inserted.rows.length} en ${Math.round((Date.now() - started) / 1000)}s`);

    const startedItems = Date.now();
    await must(
      `WITH targets AS (
         SELECT o.id, row_number() OVER (ORDER BY o.created_at, o.id) AS rn
         FROM orders o
         WHERE o.guest_email::text LIKE $1
           AND NOT EXISTS (SELECT 1 FROM order_items oi WHERE oi.order_id = o.id)
       ), variants AS (
         SELECT array_agg(pv.id ORDER BY pv.id) AS ids
         FROM product_variants pv JOIN products p ON p.id = pv.product_id
         WHERE p.slug LIKE $2
       )
       INSERT INTO order_items
         (order_id, variant_id, product_title, variant_name, fulfillment_type, quantity,
          list_price, promo_discount_pct, reseller_discount_pct, unit_price, line_total,
          input_data, fulfillment_status)
       SELECT t.id, v.ids[1 + (t.rn % array_length(v.ids, 1))::int], 'Audit seed', 'Variante audit',
              'own_stock', 1, 100, 0, 0, 100, 100, '{}'::jsonb,
              (ARRAY['pending','reserved','delivered','processing'])[1 + (t.rn % 4)]
       FROM targets t, variants v`,
      [`${MARKER_EMAIL_PREFIX}%`, `${MARKER_SLUG_PREFIX}%`],
    );
    console.log(`   ítems en ${Math.round((Date.now() - startedItems) / 1000)}s`);
  }

  console.log("4/6 stock units (50k)…");
  const units = await must(
    `SELECT count(*)::int AS n FROM stock_units su
     JOIN product_variants pv ON pv.id = su.variant_id
     JOIN products p ON p.id = pv.product_id
     WHERE p.slug LIKE $1 AND su.batch_id IS NULL`,
    [`${MARKER_SLUG_PREFIX}%`],
  );
  const missingUnits = Math.max(0, TARGET.units - units.rows[0].n);
  if (missingUnits > 0) {
    await must(
      `WITH variants AS (
         SELECT array_agg(pv.id ORDER BY pv.id) AS ids
         FROM product_variants pv JOIN products p ON p.id = pv.product_id
         WHERE p.slug LIKE $1
       )
       INSERT INTO stock_units (variant_id, payload_enc, content_hash, status)
       SELECT v.ids[1 + (n % array_length(v.ids, 1))::int], '\\x00'::bytea,
              decode(md5('audit-seed-unit-' || n::text), 'hex'), 'available'
       FROM generate_series(1, $2::int) AS n, variants v`,
      [`${MARKER_SLUG_PREFIX}%`, missingUnits],
    );
  }

  console.log("5/6 espejo de proveedor (1k)…");
  await must(
    `INSERT INTO provider_variants
       (provider, external_price_id, external_product_id, external_title, external_name,
        currency, cost, stock, is_active, additional_fields, raw, last_seen_at, cost_source_amount,
        cost_source_currency)
     SELECT 'zonamovie', 'audit-seed-plan-' || n, NULL, 'Audit plan ' || n, 'Audit plan ' || n,
            'USD', n % 50, NULL, true, '{}'::jsonb, '{}'::jsonb, now(), n, 'USD'
     FROM generate_series(1, $1::int) AS n
     ON CONFLICT (provider, external_price_id) DO NOTHING`,
    [TARGET.mirror],
  );

  console.log("6/6 analyze…");
  await must(`ANALYZE orders, order_items, product_variants, products, users, stock_units, provider_variants`);
  console.log("listo.");
}

const QUERIES = [
  {
    name: "admin · lista de pedidos (primera página, sin filtros)",
    sql: `SELECT o.id::text AS "id", o.public_code AS "publicCode", o.status, o.currency,
                 o.total::text AS "total", o.needs_attention AS "needsAttention",
                 o.created_at::text AS "createdAt",
                 COALESCE(u.email::text, o.guest_email::text) AS "clientEmail",
                 COALESCE(u.anonymized_at IS NOT NULL, false) AS "clientAnonymized"
          FROM orders o LEFT JOIN users u ON u.id = o.user_id
          ORDER BY o.created_at DESC, o.id DESC LIMIT 51`,
    params: [],
  },
  {
    name: "admin · lista filtrada (status=paid, needs_attention=false)",
    sql: `SELECT o.id::text AS "id", o.public_code, o.status, o.currency, o.total::text AS "total",
                 o.created_at::text AS "createdAt",
                 COALESCE(u.email::text, o.guest_email::text) AS "clientEmail"
          FROM orders o LEFT JOIN users u ON u.id = o.user_id
          WHERE o.status = $1 AND o.needs_attention = $2
          ORDER BY o.created_at DESC, o.id DESC LIMIT 51`,
    params: ["paid", false],
  },
  {
    name: "admin · conteo del 'ver más' (sin filtros, LEFT JOIN users)",
    sql: `SELECT count(*)::int AS count FROM orders o LEFT JOIN users u ON u.id = o.user_id`,
    params: [],
  },
  {
    name: "cuenta · pedidos del usuario (primera página)",
    sql: `WITH page AS (
            SELECT id, public_code, status, created_at, currency, total::text AS total
            FROM orders WHERE user_id = $1
              AND ($2::timestamptz IS NULL OR (created_at, id) < ($2::timestamptz, $3::uuid))
            ORDER BY created_at DESC, id DESC LIMIT $4
          )
          SELECT p.id, p.public_code, p.status, p.created_at, p.currency, p.total,
                 oi.id AS item_id, oi.product_title, oi.variant_name, oi.quantity,
                 oi.fulfillment_status, d.delivered_at
          FROM page p
          LEFT JOIN order_items oi ON oi.order_id = p.id
          LEFT JOIN deliveries d ON d.order_item_id = oi.id AND d.status = 'delivered'
          ORDER BY p.created_at DESC, p.id DESC, oi.created_at ASC`,
    params: [],
    needsUser: true,
  },
  {
    name: "admin proveedores · espejo (50 filas, 3 subqueries por fila)",
    sql: `SELECT pv.id, pv.external_price_id, pv.external_title, pv.cost,
                 pv.cost_source_amount, pv.cost_source_currency, pv.is_active,
                 COALESCE(pv.additional_fields->>'is_trial', 'false') = 'true' AS is_trial,
                 pv.missing_since, pv.last_seen_at,
                 (SELECT count(*) FROM product_variants v
                  WHERE v.provider_variant_id = pv.id AND v.deleted_at IS NULL) AS linked_variants,
                 (SELECT count(*) FROM product_variants v
                  JOIN v_variant_availability va ON va.variant_id = v.id
                  WHERE v.provider_variant_id = pv.id AND v.deleted_at IS NULL
                    AND va.is_available) AS linked_visible
          FROM provider_variants pv
          WHERE pv.provider = $1
          ORDER BY pv.missing_since NULLS FIRST, pv.external_title NULLS LAST, pv.external_price_id
          LIMIT $2`,
    params: ["zonamovie", 50],
  },
];

function summarize(plan) {
  const root = plan.Plan;
  const flat = [];
  const walk = (node, depth = 0) => {
    flat.push({ node: node["Node Type"], depth, rows: node["Actual Rows"], ms: node["Actual Total Time"], detail: node });
    for (const child of node.Plans ?? []) walk(child, depth + 1);
  };
  walk(root);
  const top = flat
    .filter((n) => ["Seq Scan", "Index Scan", "Index Only Scan", "Bitmap Heap Scan", "Sort", "Hash Join", "Nested Loop", "CTE Scan", "Memoize"].includes(n.node))
    .slice(0, 8)
    .map((n) => `${" ".repeat(n.depth)}${n.node} (rows=${n.rows}, ${n.ms?.toFixed?.(1)} ms)`);
  return {
    executionMs: plan["Execution Time"],
    planningMs: plan["Planning Time"],
    nodes: top,
    reads: root["Shared Read Blocks"] ?? 0,
    hits: root["Shared Hit Blocks"] ?? 0,
  };
}

async function explainAll() {
  const seededInfo = await seeded();
  console.log(`\nEXPLAIN sobre ${host} (orders=${seededInfo.orders}, mirror=${seededInfo.mirror})`);
  let userId = null;
  const user = await must(`SELECT id FROM users WHERE email = $1 LIMIT 1`, ["audit-seed-user@example.test"]);
  userId = user.rows[0]?.id ?? null;
  for (const query of QUERIES) {
    const params = query.needsUser ? [userId, null, null, 20] : query.params;
    if (query.needsUser && !userId) {
      console.log(`\n- ${query.name}: omitida (no hay usuario sembrado)`);
      continue;
    }
    try {
      const result = await pool.query(`EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ${query.sql}`, params);
      const plan = result.rows[0]["QUERY PLAN"][0];
      const summary = summarize(plan);
      console.log(`\n- ${query.name}`);
      console.log(`  execution=${summary.executionMs.toFixed(1)}ms planning=${summary.planningMs.toFixed(1)}ms reads=${summary.reads} hits=${summary.hits}`);
      for (const node of summary.nodes) console.log(`  ${node}`);
    } catch (error) {
      console.log(`\n- ${query.name}: ERROR ${error.message}`);
    }
  }
}

try {
  if (!process.argv.includes("--explain")) await seed();
  await explainAll();
} finally {
  await pool.end();
}
