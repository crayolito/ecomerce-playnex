#!/usr/bin/env node
/**
 * Limpieza LOCAL (QA/dev) de todo lo relacionado a productos legados
 * account_pool/code_pool: pedidos 100% de esos productos (con sus pagos,
 * refunds, entregas, conversaciones/mensajes, wallet_ledger asociado),
 * ítems, variantes, imágenes, stock_units, lotes y productos.
 *
 * Requiere dump previo. Solo corre contra loopback y bases *_qa/_local/_dev/_test.
 * Uso: set -a; . ./.env.local; set +a; node scripts/cleanup-old-pool-local.mjs --apply
 */
import pg from "pg";

const apply = process.argv.includes("--apply");
const url = process.env.DATABASE_URL ?? process.env.DBMATE_DATABASE_URL ?? process.env.DIRECT_DATABASE_URL;
if (!url) {
  console.error("Falta DATABASE_URL/DBMATE_DATABASE_URL en el entorno.");
  process.exit(1);
}
const parsed = new URL(url);
const host = parsed.hostname;
const dbName = parsed.pathname.replace(/^\//, "");
if (!["127.0.0.1", "localhost"].includes(host)) {
  console.error(`Rechazado: host ${host} no es local.`);
  process.exit(1);
}
if (!/(_qa|_local|_dev|_test)$/.test(dbName) || /prod/i.test(dbName)) {
  console.error(`Rechazado: base ${dbName} no es local de desarrollo/test.`);
  process.exit(1);
}

const OLD_TYPES = "('account_pool','code_pool')";
const client = new pg.Client({ connectionString: url });
await client.connect();

function log(tag, rowCount) {
  console.log(`${tag}: ${rowCount}`);
}

try {
  await client.query("BEGIN");
  // `wallet_ledger` y `fraud_decisions` son append-only por trigger. La limpieza local
  // requiere retirar asientos/decisiones de pedidos legados; el ALTER es transaccional:
  // si hay error o rollback, los triggers quedan restaurados. Se re-habilitan antes del COMMIT.
  await client.query("ALTER TABLE wallet_ledger DISABLE TRIGGER trg_wallet_ledger_append_only");
  await client.query("ALTER TABLE fraud_decisions DISABLE TRIGGER trg_fraud_decisions_append_only");

  const oldProducts = await client.query(
    `SELECT id FROM products WHERE manual_fulfillment_type IN ${OLD_TYPES} FOR UPDATE`,
  );
  const oldVariants = `SELECT v.id, v.product_id FROM product_variants v WHERE v.product_id = ANY($1::uuid[])`;
  const variantsRes = await client.query(oldVariants, [oldProducts.rows.map((r) => r.id)]);
  const variantIds = variantsRes.rows.map((r) => r.id);

  // Órdenes con ítems viejos: abortar si alguna es mixta (seguridad).
  const mixed = await client.query(
    `SELECT o.public_code
       FROM orders o
       JOIN order_items oi ON oi.order_id = o.id
      WHERE oi.variant_id = ANY($1::uuid[])
        AND EXISTS (
          SELECT 1 FROM order_items other
           WHERE other.order_id = o.id
             AND NOT (other.variant_id = ANY($1::uuid[]))
        )`,
    [variantIds],
  );
  if (mixed.rowCount > 0) {
    throw new Error(
      `Pedidos mixtos (no se borran automáticamente): ${mixed.rows.map((r) => r.public_code).join(", ")}`,
    );
  }

  const itemsRes = await client.query(
    `SELECT id, order_id FROM order_items WHERE variant_id = ANY($1::uuid[])`,
    [variantIds],
  );
  const itemIds = itemsRes.rows.map((r) => r.id);
  const orderIds = [...new Set(itemsRes.rows.map((r) => r.order_id))];

  // 1) Conversaciones de esas órdenes/ítems: mensajes, refunds, conversaciones.
  const convRes = await client.query(
    `SELECT id FROM conversations WHERE order_id = ANY($1::uuid[]) OR order_item_id = ANY($2::uuid[])`,
    [orderIds, itemIds],
  );
  const convIds = convRes.rows.map((r) => r.id);

  log("messages", (await client.query(`DELETE FROM messages WHERE conversation_id = ANY($1::uuid[])`, [convIds])).rowCount);

  // Refunds: primero asientos del ledger que los referencian.
  const ledgerUsersRes = await client.query(
    `SELECT DISTINCT user_id FROM wallet_ledger
      WHERE order_id = ANY($1::uuid[])
         OR refund_id IN (SELECT id FROM refunds WHERE order_id = ANY($1::uuid[]))`,
    [orderIds],
  );
  const ledgerRow = await client.query(
    `DELETE FROM wallet_ledger
      WHERE order_id = ANY($1::uuid[])
         OR refund_id IN (SELECT id FROM refunds WHERE order_id = ANY($1::uuid[]))`,
    [orderIds],
  );
  log("wallet_ledger", ledgerRow.rowCount);
  const usersToRecalc = new Set(ledgerUsersRes.rows.map((r) => r.user_id));
  // Recalcular saldo desde el ledger restante (consistente con el trigger).
  for (const userId of usersToRecalc) {
    await client.query(
      `UPDATE wallets
          SET balance = COALESCE((SELECT SUM(amount) FROM wallet_ledger WHERE user_id = $1), 0),
              balance_usd = COALESCE((SELECT SUM(amount_usd) FROM wallet_ledger WHERE user_id = $1), 0),
              updated_at = now()
        WHERE user_id = $1`,
      [userId],
    );
  }

  log("refunds", (await client.query(`DELETE FROM refunds WHERE order_id = ANY($1::uuid[])`, [orderIds])).rowCount);
  log("deliveries", (await client.query(`DELETE FROM deliveries WHERE order_item_id = ANY($1::uuid[])`, [itemIds])).rowCount);
  log("conversations", (await client.query(`DELETE FROM conversations WHERE id = ANY($1::uuid[])`, [convIds])).rowCount);
  log("provider_orders", (await client.query(`DELETE FROM provider_orders WHERE order_item_id = ANY($1::uuid[])`, [itemIds])).rowCount);
  // stock_units antes de order_items (FK order_item_id y unidades de las variantes viejas).
  log("stock_units", (await client.query(`DELETE FROM stock_units WHERE variant_id = ANY($1::uuid[])`, [variantIds])).rowCount);
  log("fraud_decisions", (await client.query(`DELETE FROM fraud_decisions WHERE order_id = ANY($1::uuid[])`, [orderIds])).rowCount);
  log("payment_late_confirmations", (await client.query(`DELETE FROM payment_late_confirmations WHERE order_id = ANY($1::uuid[])`, [orderIds])).rowCount);
  log("checkout_device_context", (await client.query(`DELETE FROM checkout_device_context WHERE order_id = ANY($1::uuid[])`, [orderIds])).rowCount);
  log("order_access_tokens", (await client.query(`DELETE FROM order_access_tokens WHERE order_id = ANY($1::uuid[])`, [orderIds])).rowCount);
  log(
    "webhook_events",
    (
      await client.query(
        `DELETE FROM webhook_events WHERE payment_id IN (SELECT id FROM payments WHERE order_id = ANY($1::uuid[]))`,
        [orderIds],
      )
    ).rowCount,
  );
  log("payments", (await client.query(`DELETE FROM payments WHERE order_id = ANY($1::uuid[])`, [orderIds])).rowCount);
  log("jobs", (await client.query(`DELETE FROM jobs WHERE payload::text ~* ($1::text)`, [orderIds.map((id) => id).join("|")])).rowCount);
  log("order_items", (await client.query(`DELETE FROM order_items WHERE id = ANY($1::uuid[])`, [itemIds])).rowCount);
  log("orders", (await client.query(`DELETE FROM orders WHERE id = ANY($1::uuid[])`, [orderIds])).rowCount);

  // 2) Catálogo/stock restante de productos viejos.
  log("stock_import_batches", (await client.query(`DELETE FROM stock_import_batches WHERE variant_id = ANY($1::uuid[])`, [variantIds])).rowCount);
  const productIds = oldProducts.rows.map((r) => r.id);
  log("product_images", (await client.query(`DELETE FROM product_images WHERE product_id = ANY($1::uuid[])`, [productIds])).rowCount);
  log("product_categories", (await client.query(`DELETE FROM product_categories WHERE product_id = ANY($1::uuid[])`, [productIds])).rowCount);
  log("product_variants", (await client.query(`DELETE FROM product_variants WHERE id = ANY($1::uuid[])`, [variantIds])).rowCount);
  log("products", (await client.query(`DELETE FROM products WHERE id = ANY($1::uuid[])`, [productIds])).rowCount);

  await client.query("ALTER TABLE wallet_ledger ENABLE TRIGGER trg_wallet_ledger_append_only");
  await client.query("ALTER TABLE fraud_decisions ENABLE TRIGGER trg_fraud_decisions_append_only");

  if (apply) {
    await client.query("COMMIT");
    console.log("Limpieza local aplicada (COMMIT).");
  } else {
    await client.query("ROLLBACK");
    console.log("Dry-run OK (ROLLBACK). Repetí con --apply para aplicar.");
  }
} catch (err) {
  await client.query("ROLLBACK").catch(() => {});
  console.error(`Error: ${err.message}`);
  process.exitCode = 1;
} finally {
  await client.end();
}
