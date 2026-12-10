import { z } from "zod";
import {
  STOCK_UNIT_NOT_FOUND,
  STOCK_UNIT_NOT_VOIDABLE,
} from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import {
  runAdminMutation,
  type ActionResult,
  type AdminDeps,
} from "../data/admin-mutation";
import { readUnitStatus, voidAvailableUnit } from "../data/stock-units";
import { MAX_VOID_REASON_LENGTH, planVoidUnit } from "../domain/stock-state";
import { enforceActionRateLimit } from "../lib/action-rate-limit";

/** `admin:stock-void:*` 120/h por actor (design §8), además del techo global. */
export const STOCK_VOID_LIMIT = 120;
export const STOCK_VOID_WINDOW_MS = 60 * 60 * 1000;

export type VoidStockUnitDTO = { id: string; status: "void" };

const inputSchema = z.strictObject({
  unitId: z.uuid(),
  /** Tipo y presencia los valida Zod; vacío/oversize lo decide el dominio. */
  reason: z.string().max(MAX_VOID_REASON_LENGTH * 4),
});

/**
 * U3.4 — anular una unidad (AC-INV-12): solo `available` → `void` con motivo.
 * Nunca burla el link con el pedido (`ck_stock_status_link`) ni borra la fila.
 */
export function voidStockUnit(
  deps: AdminDeps,
  raw: unknown,
): Promise<ActionResult<VoidStockUnitDTO>> {
  return runAdminMutation(deps, raw, {
    action: "stock.unit.void",
    entityType: "stock_unit",
    invalidate: null,
    schema: inputSchema,
    mutate: async (client, input, actor) => {
      enforceActionRateLimit(deps, {
        key: `admin:stock-void:${actor.userId}`,
        limit: STOCK_VOID_LIMIT,
        windowMs: STOCK_VOID_WINDOW_MS,
      });

      // El motivo se valida con el dominio (mismo criterio que el test puro).
      const plan = planVoidUnit({ status: "available", reason: input.reason });
      if (!plan.ok) throw new BusinessError(plan.code);

      const updated = await voidAvailableUnit(client, input.unitId, plan.reason);
      if (!updated) {
        const status = await readUnitStatus(client, input.unitId);
        if (!status) throw new BusinessError(STOCK_UNIT_NOT_FOUND);
        // `reserved`/`delivered`/`void` (o carrera perdida): no se anula.
        throw new BusinessError(STOCK_UNIT_NOT_VOIDABLE);
      }

      const data: VoidStockUnitDTO = { id: updated.id, status: "void" };
      return {
        entityId: updated.id,
        before: { status: "available" },
        // Sin contenido ni ids de terceros: estado, motivo y variante.
        after: { status: "void", void_reason: plan.reason, variant_id: updated.variantId },
        data,
      };
    },
  });
}
