import { z } from "zod";

/**
 * Inputs de las acciones admin del home (specs/home-editable D4).
 * El contenido se valida completo con `validateHomeContent` (anti-precio +
 * Zod estricto + tamaño) dentro de la TX; acá solo se acota el envelope.
 */

export const HOME_REVISION_MAX = 1_000_000;

const revisionSchema = z.number().int().min(1).max(HOME_REVISION_MAX);

export const saveHomeDraftInputSchema = z.strictObject({
  content: z.unknown(),
  revision: revisionSchema,
});

export const publishHomeInputSchema = z.strictObject({
  revision: revisionSchema,
});

export const restoreHomeVersionInputSchema = z.strictObject({
  version: z.number().int().min(1).max(HOME_REVISION_MAX),
  revision: revisionSchema,
});

export const searchHomeProductsInputSchema = z.strictObject({
  q: z.string().trim().min(2).max(60),
  limit: z.number().int().min(1).max(20).default(10),
});

const PRODUCT_UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const toggleHomePromoProductInputSchema = z.strictObject({
  productId: z.string().regex(PRODUCT_UUID_RE),
  featured: z.boolean(),
});

export type SaveHomeDraftInput = z.output<typeof saveHomeDraftInputSchema>;
export type PublishHomeInput = z.output<typeof publishHomeInputSchema>;
export type RestoreHomeVersionInput = z.output<typeof restoreHomeVersionInputSchema>;
export type SearchHomeProductsInput = z.output<typeof searchHomeProductsInputSchema>;
export type ToggleHomePromoProductInput = z.output<typeof toggleHomePromoProductInputSchema>;
