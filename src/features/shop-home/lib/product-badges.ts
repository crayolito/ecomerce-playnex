export type ProductBadge = "Top en ventas" | "Nueva" | "Popular";

const NEW_PRODUCT_WINDOW_MS = 14 * 24 * 60 * 60 * 1000;

export type AutoProductBadgeInput = {
  /** Fecha ISO de creación del producto. */
  createdAt: string | null | undefined;
  /** Puesto (1..8) por unidades vendidas en pedidos pagados de los últimos 30 días. */
  salesRank30d: number | null | undefined;
  now?: Date;
};

/**
 * Regla de badges automáticos (S3): máximo uno por card.
 * Prioridad: Top en ventas (puestos 1-3) → Nueva (≤ 14 días) → Popular (puestos 4-8).
 * Sin ventas no hay badge de ranking; productos viejos sin ranking no llevan badge.
 */
export function resolveAutoProductBadge({
  createdAt,
  salesRank30d,
  now = new Date(),
}: AutoProductBadgeInput): ProductBadge | null {
  if (
    typeof salesRank30d === "number" &&
    Number.isInteger(salesRank30d) &&
    salesRank30d >= 1 &&
    salesRank30d <= 3
  ) {
    return "Top en ventas";
  }
  if (typeof createdAt === "string" && createdAt.length > 0) {
    const created = new Date(createdAt);
    if (!Number.isNaN(created.getTime())) {
      const ageMs = now.getTime() - created.getTime();
      if (ageMs >= 0 && ageMs <= NEW_PRODUCT_WINDOW_MS) return "Nueva";
    }
  }
  if (
    typeof salesRank30d === "number" &&
    Number.isInteger(salesRank30d) &&
    salesRank30d >= 4 &&
    salesRank30d <= 8
  ) {
    return "Popular";
  }
  return null;
}

/** El ribbon manual del editor del Home tiene prioridad y reemplaza al badge automático. */
export function resolvePromoBadge(
  input: AutoProductBadgeInput & { manualRibbon?: string | null },
): ProductBadge | null {
  if (typeof input.manualRibbon === "string" && input.manualRibbon.trim().length > 0) {
    return null;
  }
  return resolveAutoProductBadge(input);
}
