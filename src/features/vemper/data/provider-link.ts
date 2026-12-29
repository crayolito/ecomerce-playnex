import type { Queryable } from "../../entrega";

/**
 * Lecturas y escrituras del linking variante ↔ plan (design §6.2, E-2).
 * SOLO `product_variants`: el espejo y las cuentas son de solo lectura acá.
 */

export type ProviderVariantForLink = {
  id: string;
  provider: string;
  externalPriceId: string;
  cost: string;
  isActive: boolean;
  missingSince: Date | null;
};

export async function findProviderVariantForLink(
  db: Queryable,
  providerVariantId: string,
): Promise<ProviderVariantForLink | null> {
  const result = await db.query<{
    id: string;
    provider: string;
    external_price_id: string;
    cost: string;
    is_active: boolean;
    missing_since: Date | null;
  }>(
    `SELECT id, provider, external_price_id, cost, is_active, missing_since
       FROM provider_variants
      WHERE id = $1`,
    [providerVariantId],
  );
  const row = result.rows[0];
  if (!row) return null;
  return {
    id: row.id,
    provider: row.provider,
    externalPriceId: row.external_price_id,
    cost: row.cost,
    isActive: row.is_active,
    missingSince: row.missing_since,
  };
}

export type ProductVariantLinkSnapshot = {
  id: string;
  fulfillmentType: string;
  providerVariantId: string | null;
  priceMode: string;
  listPrice: string;
  isEnabled: boolean;
};

export async function findProductVariantLinkSnapshot(
  db: Queryable,
  productVariantId: string,
): Promise<ProductVariantLinkSnapshot | null> {
  const result = await db.query<{
    id: string;
    fulfillment_type: string;
    provider_variant_id: string | null;
    price_mode: string;
    list_price: string;
    is_enabled: boolean;
  }>(
    `SELECT id, fulfillment_type, provider_variant_id, price_mode, list_price, is_enabled
       FROM product_variants
      WHERE id = $1 AND deleted_at IS NULL`,
    [productVariantId],
  );
  const row = result.rows[0];
  if (!row) return null;
  return {
    id: row.id,
    fulfillmentType: row.fulfillment_type,
    providerVariantId: row.provider_variant_id,
    priceMode: row.price_mode,
    listPrice: row.list_price,
    isEnabled: row.is_enabled,
  };
}

/** Cuentas y Códigos fijan su modo de entrega al crearse: ni vincular ni desvincular puede cambiarlo. */
export async function hasLockedDeliveryMode(db: Queryable, productVariantId: string): Promise<boolean> {
  const result = await db.query(
    `SELECT 1
       FROM product_variants v
       JOIN products p ON p.id = v.product_id
      WHERE v.id = $1 AND p.manual_fulfillment_type IN ('account_pool', 'code_pool')`,
    [productVariantId],
  );
  return result.rows.length > 0;
}

export type LinkProductVariantInput = {
  productVariantId: string;
  providerVariantId: string;
  fulfillmentType: "provider_code" | "provider_topup";
  /** Costo del espejo: se copia, nunca se recibe del cliente (§3). */
  cost: string;
  isEnabled: boolean;
  margins: {
    clientBob: number | null;
    clientUsd: number | null;
    resellerBob: number | null;
    resellerUsd: number | null;
  };
};

/**
 * Alta/edición del vínculo en UNA query. `price_mode='commission'` (legado) y
 * `list_price=0` son el contrato con Catálogo: el precio se **deriva**, no se
 * persiste. Los 4 slots pasan a `derived` con su margen y **sin monto**: el
 * resolver (`price-resolver.ts`) calcula costo + margen en cada lectura, así que
 * dejar el slot en `manual` con un monto viejo sería el precio equivocado.
 * `cost_amount` sale del espejo y es lo único que ancla la derivación.
 * `input_schema` se conserva: enlazar un proveedor no pisa los campos del comprador ya definidos.
 */
export async function linkProductVariant(
  db: Queryable,
  input: LinkProductVariantInput,
): Promise<void> {
  await db.query(
    `UPDATE product_variants
       SET fulfillment_type = $2,
           provider_variant_id = $3,
           price_mode = 'commission',
           list_price = 0,
           commission_pct = NULL,
           cost_amount = $4::numeric,
           cost_currency = 'USD',
           price_client_bob_mode = 'derived',
           price_client_bob_amount = NULL,
           price_client_bob_margin_pct = $5,
           price_client_usd_mode = 'derived',
           price_client_usd_amount = NULL,
           price_client_usd_margin_pct = $6,
           price_reseller_bob_mode = 'derived',
           price_reseller_bob_amount = NULL,
           price_reseller_bob_margin_pct = $7,
           price_reseller_usd_mode = 'derived',
           price_reseller_usd_amount = NULL,
           price_reseller_usd_margin_pct = $8,
           is_enabled = $9,
           updated_at = now()
     WHERE id = $1 AND deleted_at IS NULL`,
    [
      input.productVariantId,
      input.fulfillmentType,
      input.providerVariantId,
      input.cost,
      input.margins.clientBob,
      input.margins.clientUsd,
      input.margins.resellerBob,
      input.margins.resellerUsd,
      input.isEnabled,
    ],
  );
}

/**
 * Baja del vínculo: la variante vuelve a `manual_chat` sin precio huérfano
 * (`ck_variant_provider_link` exige `provider_variant_id` NULL y `fixed`).
 * El costo del proveedor se limpia para no dejar un costo que ya no aplica, y
 * los 4 slots vuelven a `manual` sin monto ni margen: un slot `derived` sin
 * costo haría fallar el resolver, y uno `manual` con el monto viejo cobraría un
 * precio que ya no corresponde. Repreciar es tarea del admin (queda deshabilitada).
 * La baja conserva `input_schema` para no perder los datos configurados del comprador.
 */
export async function unlinkProductVariant(
  db: Queryable,
  productVariantId: string,
): Promise<void> {
  await db.query(
    `UPDATE product_variants
       SET fulfillment_type = 'manual_chat',
           provider_variant_id = NULL,
           price_mode = 'fixed',
           commission_pct = NULL,
           cost_amount = NULL,
           cost_currency = NULL,
           price_client_bob_mode = 'manual',
           price_client_bob_amount = NULL,
           price_client_bob_margin_pct = NULL,
           price_client_usd_mode = 'manual',
           price_client_usd_amount = NULL,
           price_client_usd_margin_pct = NULL,
           price_reseller_bob_mode = 'manual',
           price_reseller_bob_amount = NULL,
           price_reseller_bob_margin_pct = NULL,
           price_reseller_usd_mode = 'manual',
           price_reseller_usd_amount = NULL,
           price_reseller_usd_margin_pct = NULL,
           is_enabled = false,
           updated_at = now()
      WHERE id = $1 AND deleted_at IS NULL`,
    [productVariantId],
  );
}

export type LinkableProductVariant = {
  id: string;
  productTitle: string;
  variantName: string;
  fulfillmentType: string;
};

/**
 * Variantes que el admin puede vincular: activas, no borradas y sin vínculo
 * vigente a otro plan (evita reemplazar un vínculo por accidente).
 */
export async function listLinkableProductVariants(
  db: Queryable,
  limit = 100,
): Promise<LinkableProductVariant[]> {
  const result = await db.query<{
    id: string;
    product_title: string;
    variant_name: string;
    fulfillment_type: string;
  }>(
    `SELECT v.id, p.title AS product_title, v.name AS variant_name, v.fulfillment_type
       FROM product_variants v
       JOIN products p ON p.id = v.product_id
      WHERE v.deleted_at IS NULL
        AND p.deleted_at IS NULL
        AND v.fulfillment_type IN ('own_stock', 'manual_chat')
        AND (p.manual_fulfillment_type IS NULL OR p.manual_fulfillment_type = 'manual_topup')
      ORDER BY p.title, v.name
      LIMIT $1`,
    [Math.min(200, Math.max(1, limit))],
  );
  return result.rows.map((row) => ({
    id: row.id,
    productTitle: row.product_title,
    variantName: row.variant_name,
    fulfillmentType: row.fulfillment_type,
  }));
}

export type LinkedProviderVariant = {
  providerVariantId: string;
  externalPriceId: string;
  productVariantId: string;
  productTitle: string;
  variantName: string;
  fulfillmentType: string;
  isEnabled: boolean;
};

/** Vínculos vigentes del proveedor: alimenta el "Desvincular" de la pantalla (AC-LINK-2). */
export async function listLinkedProviderVariants(
  db: Queryable,
  provider: string,
): Promise<LinkedProviderVariant[]> {
  const result = await db.query<{
    provider_variant_id: string;
    external_price_id: string;
    product_variant_id: string;
    product_title: string;
    variant_name: string;
    fulfillment_type: string;
    is_enabled: boolean;
  }>(
    `SELECT pv.id AS provider_variant_id, pv.external_price_id, v.id AS product_variant_id,
            p.title AS product_title, v.name AS variant_name, v.fulfillment_type, v.is_enabled
       FROM product_variants v
       JOIN provider_variants pv ON pv.id = v.provider_variant_id
       JOIN products p ON p.id = v.product_id
      WHERE pv.provider = $1 AND v.deleted_at IS NULL AND p.deleted_at IS NULL
      ORDER BY p.title, v.name`,
    [provider],
  );
  return result.rows.map((row) => ({
    providerVariantId: row.provider_variant_id,
    externalPriceId: row.external_price_id,
    productVariantId: row.product_variant_id,
    productTitle: row.product_title,
    variantName: row.variant_name,
    fulfillmentType: row.fulfillment_type,
    isEnabled: row.is_enabled,
  }));
}
