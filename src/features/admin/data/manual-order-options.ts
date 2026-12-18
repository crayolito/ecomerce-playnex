import "server-only";
import type { Pool } from "pg";

/**
 * Catálogo para el alta manual de pedidos: buscar variantes y resolver un
 * usuario registrado por email. Allowlist mínima; nunca devuelve costos ni
 * datos sensibles más allá de lo que el admin ya ve en su panel.
 */

type DB = Pick<Pool, "query">;

export type ManualOrderVariantOption = {
  variantId: string;
  productTitle: string;
  variantName: string;
  fulfillmentType: string;
  isEnabled: boolean;
};

export type ManualOrderBuyerOption = {
  userId: string;
  email: string;
  role: string;
};

function escapeLike(term: string): string {
  return term.replace(/[\\%_]/g, (char) => `\\${char}`);
}

export async function searchManualOrderVariants(
  db: DB,
  input: { q: string; limit: number },
): Promise<ManualOrderVariantOption[]> {
  const pattern = `%${escapeLike(input.q)}%`;
  const result = await db.query<ManualOrderVariantOption>(
    `SELECT v.id::text AS "variantId",
            p.title AS "productTitle",
            v.name AS "variantName",
            v.fulfillment_type AS "fulfillmentType",
            v.is_enabled AS "isEnabled"
       FROM product_variants v
       JOIN products p ON p.id = v.product_id
      WHERE v.deleted_at IS NULL
        AND p.deleted_at IS NULL
        AND p.status = 'active'
        AND (p.title ILIKE $1 ESCAPE '\\' OR v.name ILIKE $1 ESCAPE '\\')
      ORDER BY lower(p.title), v.position, v.id
      LIMIT $2`,
    [pattern, input.limit],
  );
  return result.rows;
}

export async function findManualOrderBuyers(
  db: DB,
  input: { email: string },
): Promise<ManualOrderBuyerOption[]> {
  const result = await db.query<ManualOrderBuyerOption>(
    `SELECT u.id::text AS "userId",
            u.email::text AS "email",
            u.role
       FROM users u
      WHERE u.email = $1::citext
        AND u.anonymized_at IS NULL
      LIMIT 5`,
    [input.email.trim().toLowerCase()],
  );
  return result.rows;
}
