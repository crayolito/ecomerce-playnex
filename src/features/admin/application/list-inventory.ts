import { z } from "zod";
import {
  AdminValidationError,
  runAdminRead,
  type ActionResult,
  type AdminDeps,
} from "../data/admin-mutation";
import {
  readInventoryVariantOptions,
  readInventoryVariants,
  readStockUnits,
  type ManualFulfillmentType,
  type StockUnitRow,
  type StockVariantCursor,
  type StockVariantRow,
} from "../data/stock-units";

/** Allowlist AC-INV-10: conteos y umbral; nunca `payload_enc`, hash ni contenido. */
export type InventoryVariantDTO = {
  variantId: string;
  productTitle: string;
  variantName: string;
  available: number;
  reserved: number;
  delivered: number;
  void: number;
  lowStockThreshold: number;
  isLowStock: boolean;
};

export type StockUnitDTO = {
  id: string;
  variantId: string;
  status: "available" | "reserved" | "delivered" | "void";
  createdAt: string;
  deliveredAt: string | null;
  voidReason: string | null;
  batchId: string | null;
};

export type InventoryDTO = {
  items: InventoryVariantDTO[];
  nextCursor: string | null;
};

const pageSchema = z.strictObject({
  cursor: z.string().max(160).optional(),
  limit: z.number().int().min(1).max(100).default(50),
  /** Búsqueda server-side por producto o variante (allowlist: solo el texto). */
  q: z.string().trim().max(80).optional(),
});

const optionsSchema = z.strictObject({
  limit: z.number().int().min(1).max(500).default(200),
});

const unitsSchema = z.strictObject({
  variantId: z.uuid(),
  limit: z.number().int().min(1).max(200).default(100),
});

/** `connection()` saca la lectura del prerender (= `no-store`), inyectable en tests. */
async function defaultEnterRequestScope(): Promise<void> {
  const { connection } = await import("next/server");
  await connection();
}

function encodeCursor(cursor: StockVariantCursor): string {
  return `${cursor.position}|${cursor.id}`;
}

function decodeCursor(raw: string): StockVariantCursor {
  const [position, id] = raw.split("|");
  const parsed = Number(position);
  if (!Number.isInteger(parsed) || parsed < 0 || !z.uuid().safeParse(id).success) {
    throw new AdminValidationError({ cursor: ["invalid"] });
  }
  return { position: parsed, id };
}

function toVariantDTO(row: StockVariantRow): InventoryVariantDTO {
  return {
    variantId: row.variantId,
    productTitle: row.productTitle,
    variantName: row.variantName,
    available: row.available,
    reserved: row.reserved,
    delivered: row.delivered,
    void: row.void,
    lowStockThreshold: row.lowStockThreshold,
    // El umbral sale de `store_settings`; cambiar el setting cambia la lectura.
    isLowStock: row.available < row.lowStockThreshold,
  };
}

function toUnitDTO(row: StockUnitRow): StockUnitDTO {
  return {
    id: row.id,
    variantId: row.variantId,
    status: row.status,
    createdAt: row.createdAt,
    deliveredAt: row.deliveredAt,
    voidReason: row.voidReason,
    batchId: row.batchId,
  };
}

export type InventoryVariantOptionDTO = {
  variantId: string;
  label: string;
  manualFulfillmentType: ManualFulfillmentType;
};

export type ListInventoryInput = z.input<typeof pageSchema>;
export type ListStockUnitsInput = z.input<typeof unitsSchema>;

/** U3.3 — listado paginado de variantes `own_stock` (AC-INV-10/11). */
export async function listInventory(
  deps: AdminDeps & { enterRequestScope?: () => Promise<void> },
  input: unknown = {},
): Promise<ActionResult<InventoryDTO>> {
  await (deps.enterRequestScope ?? defaultEnterRequestScope)();
  return runAdminRead(deps, "stock.inventory.list", async (db) => {
    const parsed = pageSchema.safeParse(input);
    if (!parsed.success) {
      const fields: Record<string, string[]> = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path.length > 0 ? issue.path.join(".") : "_";
        (fields[key] ??= []).push(issue.code);
      }
      throw new AdminValidationError(fields);
    }
    const page = await readInventoryVariants(db, {
      cursor: parsed.data.cursor ? decodeCursor(parsed.data.cursor) : undefined,
      limit: parsed.data.limit,
      ...(parsed.data.q ? { q: parsed.data.q } : {}),
    });
    return {
      items: page.items.map(toVariantDTO),
      nextCursor: page.nextCursor ? encodeCursor(page.nextCursor) : null,
    };
  });
}

/**
 * Opciones del import: catálogo `own_stock` completo (hasta 200), para no
 * limitar el selector a la página de inventario que el admin tenga abierta.
 */
export async function listInventoryOptions(
  deps: AdminDeps & { enterRequestScope?: () => Promise<void> },
  input: unknown = {},
): Promise<ActionResult<InventoryVariantOptionDTO[]>> {
  await (deps.enterRequestScope ?? defaultEnterRequestScope)();
  return runAdminRead(deps, "stock.inventory.options", async (db) => {
    const parsed = optionsSchema.safeParse(input);
    if (!parsed.success) {
      const fields: Record<string, string[]> = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path.length > 0 ? issue.path.join(".") : "_";
        (fields[key] ??= []).push(issue.code);
      }
      throw new AdminValidationError(fields);
    }
    const rows = await readInventoryVariantOptions(db, { limit: parsed.data.limit });
    return rows.map((row) => ({
      variantId: row.variantId,
      label: `${row.productTitle} · ${row.variantName}`,
      manualFulfillmentType: row.manualFulfillmentType,
    }));
  });
}

/** U3.3 — unidades de una variante para anular; sin contenido (AC-INV-10/12). */
export async function listStockUnits(
  deps: AdminDeps & { enterRequestScope?: () => Promise<void> },
  input: unknown,
): Promise<ActionResult<StockUnitDTO[]>> {
  await (deps.enterRequestScope ?? defaultEnterRequestScope)();
  return runAdminRead(deps, "stock.units.list", async (db) => {
    const parsed = unitsSchema.safeParse(input);
    if (!parsed.success) {
      const fields: Record<string, string[]> = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path.length > 0 ? issue.path.join(".") : "_";
        (fields[key] ??= []).push(issue.code);
      }
      throw new AdminValidationError(fields);
    }
    const units = await readStockUnits(db, parsed.data.variantId, { limit: parsed.data.limit });
    return units.map(toUnitDTO);
  });
}
