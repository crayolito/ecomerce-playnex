import { z } from "zod";
import {
  INPUT_DATA_INVALID,
  VALIDATION_FAILED,
} from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import { loadLatestUsdToBobRate } from "../../product-detail/lib/price-fx";
import { resolveUnitPrice } from "../../product-detail/lib/price-resolver";
import {
  addLineToSubtotal,
  applyDiscountPct,
  costSnapshot,
  totalFromSubtotalCents,
} from "../../checkout/lib/create-order-money";
import { freezeFxRateToBob } from "../../checkout/lib/fx-freeze";
import { enqueueOrderExpireJob } from "../../checkout/lib/order-expire-job";
import { planOwnStockReservations } from "../../checkout/lib/stock-reserve-plan";
import { decrementManualStock, reserveOwnStock } from "../../checkout/lib/stock";
import {
  shouldValidateInputFormat,
  validateCheckoutInputData,
} from "../../checkout/lib/validate-input-data";
import { insertReleaseJob } from "../../entrega/data/jobs";
import {
  insertManualOrder,
  loadManualOrderVariant,
} from "../data/manual-order";
import {
  runAdminMutation,
  type ActionResult,
  type AdminDeps,
} from "../data/admin-mutation";
import type { SessionDTO } from "../../../lib/session/types";

export type CreateManualOrderDTO = {
  id: string;
  publicCode: string;
  status: "pending_payment" | "paid";
  currency: "BOB" | "USD";
  total: string;
  origin: "admin";
};

const lineSchema = z.strictObject({
  variantId: z.uuid(),
  quantity: z.number().int().min(1).max(999),
  inputData: z.record(z.string(), z.unknown()).optional(),
});

const inputSchema = z.strictObject({
  buyerType: z.enum(["guest", "customer", "reseller"]),
  /** Email del invitado (cuando `buyerType = guest`). */
  guestEmail: z.email().max(254).optional(),
  /** UUID de usuario registrado (cuando `buyerType = customer | reseller`). */
  userId: z.uuid().optional(),
  currency: z.enum(["BOB", "USD"]),
  status: z.enum(["pending_payment", "paid"]).optional(),
  lines: z.array(lineSchema).min(1).max(50),
});

export type CreateManualOrderInput = z.input<typeof inputSchema>;

/**
 * Alta manual de pedido por admin (S5). Precios SIEMPRE del servidor: se reutiliza
 * `resolveUnitPrice` con una sesión del comprador (reseller → audiencia reseller)
 * y se ignora cualquier precio que venga del cliente. La reserva de stock, los
 * ítems, el pedido, la auditoría y el encolado viven en la MISMA transacción.
 */
export function createManualOrder(
  deps: AdminDeps,
  raw: unknown,
): Promise<ActionResult<CreateManualOrderDTO>> {
  return runAdminMutation(deps, raw, {
    action: "orders.manual_create",
    entityType: "order",
    invalidate: null,
    schema: inputSchema,
    mutate: async (client, input, actor) => {
      // S3: pedidos nuevos siempre USD; BOB rechazado explícitamente.
      if (input.currency !== "USD") {
        throw new BusinessError(VALIDATION_FAILED);
      }
      const orderCurrency = "USD" as const;
      if (input.buyerType === "guest" && !input.guestEmail) {
        throw new BusinessError(INPUT_DATA_INVALID);
      }
      if (input.buyerType !== "guest" && !input.userId) {
        throw new BusinessError(INPUT_DATA_INVALID);
      }

      // Comprador real (para resolver audiencia/precio de forma consistente).
      let buyerSession: SessionDTO | null = null;
      let buyerEmail: string | null = null;
      if (input.buyerType !== "guest") {
        const user = await client.query<{ id: string; role: string; email: string }>(
          `SELECT id::text AS id, role, email::text AS email
             FROM users
            WHERE id = $1::uuid
              AND anonymized_at IS NULL`,
          [input.userId],
        );
        const row = user.rows[0];
        if (!row) throw new BusinessError(INPUT_DATA_INVALID);
        buyerSession = { userId: row.id, role: row.role as SessionDTO["role"] };
        buyerEmail = row.email;
      } else {
        buyerEmail = (input.guestEmail ?? "").trim().toLowerCase();
      }

      const fxRate = freezeFxRateToBob(await loadLatestUsdToBobRate(client));
      const settings = await client.query<{ reseller_discount_pct: string }>(
        `SELECT reseller_discount_pct::text AS reseller_discount_pct
           FROM store_settings WHERE id = true`,
      );
      if (!settings.rows[0]) throw new BusinessError(VALIDATION_FAILED);
      const resellerDiscountPctRaw = settings.rows[0].reseller_discount_pct;
      const priceAudience: "client" | "reseller" =
        input.buyerType === "reseller" ? "reseller" : "client";
      const resellerDiscountPct = priceAudience === "reseller" ? resellerDiscountPctRaw : "0";

      const lines: {
        variantId: string;
        productTitle: string;
        variantName: string;
        fulfillmentType: string;
        stockQuantity: number | null;
        quantity: number;
        listPrice: string;
        resellerDiscountPct: string;
        unitPrice: string;
        lineTotal: string;
        costAmount: string | null;
        costCurrency: "BOB" | "USD" | null;
        costFxRate: string | null;
        costBob: string | null;
        inputData: Record<string, unknown>;
        fulfillmentStatus: "reserved" | "pending";
      }[] = [];
      let subtotalCents = 0;

      for (const line of input.lines) {
        const snap = await loadManualOrderVariant(client, line.variantId);
        const inputData = validateCheckoutInputData(
          line.inputData ?? {},
          snap.inputSchema,
          {
            allowNumber: snap.manualFulfillmentType === "manual_topup",
            validateFormat: shouldValidateInputFormat({
              fulfillmentType: snap.fulfillmentType,
              manualFulfillmentType: snap.manualFulfillmentType,
            }),
          },
        );
        const price = await resolveUnitPrice({
          variantId: line.variantId,
          session: buyerSession,
          currency: orderCurrency,
          pool: client as never,
        });
        if (price.currency !== orderCurrency) {
          throw new BusinessError(VALIDATION_FAILED);
        }
        const unitAmount =
          resellerDiscountPct === "0"
            ? price.amount
            : applyDiscountPct(price.amount, resellerDiscountPct);
        const rolled = addLineToSubtotal(subtotalCents, unitAmount, line.quantity);
        subtotalCents = rolled.nextSubtotalCents;
        const costs = costSnapshot({
          priceMode: price.priceMode,
          costAmount: snap.costAmount,
          costCurrency: snap.costCurrency,
          fxRateToBob: fxRate,
          orderCurrency,
        });
        lines.push({
          variantId: line.variantId,
          productTitle: snap.productTitle,
          variantName: snap.variantName,
          fulfillmentType: snap.fulfillmentType,
          stockQuantity: snap.stockQuantity,
          quantity: line.quantity,
          listPrice: price.amount,
          resellerDiscountPct,
          unitPrice: unitAmount,
          lineTotal: rolled.lineTotal,
          costAmount: costs.costAmount,
          costCurrency: costs.costCurrency,
          costFxRate: costs.costFxRate,
          costBob: costs.costBob,
          inputData,
          // Own stock reserva tras insertar; el resto arranca pendiente.
          fulfillmentStatus: snap.fulfillmentType === "own_stock" ? "reserved" : "pending",
        });
      }

      const total = totalFromSubtotalCents(subtotalCents);
      const status = input.status ?? "pending_payment";
      const now = deps.clock?.now() ?? new Date();
      // TTL de reserva alineado al checkout: sale de `store_settings` (no se inventa).
      const ttlRow = await client.query<{ reservation_ttl_minutes: number }>(
        `SELECT reservation_ttl_minutes FROM store_settings WHERE id = true`,
      );
      const ttlMinutes = ttlRow.rows[0]?.reservation_ttl_minutes ?? 30;
      const reservedUntil = new Date(now.getTime() + ttlMinutes * 60_000);
      const expiresAt = status === "pending_payment" ? reservedUntil : null;

      const created = await insertManualOrder(client, {
        userId: input.userId ?? "",
        guestEmail: input.buyerType === "guest" ? buyerEmail : null,
        buyerType: input.buyerType,
        adminId: actor.userId,
        currency: orderCurrency,
        subtotal: total,
        total,
        priceAudience,
        fxRateToBob: fxRate,
        status,
        paidAt: status === "paid" ? now.toISOString() : null,
        expiresAt: expiresAt ? expiresAt.toISOString() : null,
        lines,
        auditIp: null,
        auditCorrelationId: actor.correlationId ?? null,
      });

      await decrementManualStock({ db: client, lines });

      const reservePlan = planOwnStockReservations(lines);
      const ownStockIndexes = lines
        .map((line, index) => (line.fulfillmentType === "own_stock" ? index : -1))
        .filter((index) => index >= 0);
      for (let p = 0; p < reservePlan.length; p += 1) {
        const item = reservePlan[p];
        const orderItemId = created.orderItemIds[ownStockIndexes[p]];
        await reserveOwnStock({
          db: client,
          variantId: item.variantId,
          orderItemId,
          quantity: item.quantity,
          reservedUntil,
        });
      }

      // Un pedido pagado manualmente se libera a entrega con el mismo helper de
      // Entrega que usa el retry admin (`insertReleaseJob`, fuente única del job).
      if (status === "paid") {
        await insertReleaseJob(client, { orderId: created.id, now });
      } else {
        await enqueueOrderExpireJob(client, {
          orderId: created.id,
          expiresAt: reservedUntil,
        });
      }

      const data: CreateManualOrderDTO = {
        id: created.id,
        publicCode: created.publicCode,
        status,
        currency: orderCurrency,
        total,
        origin: "admin",
      };
      return {
        entityId: created.id,
        before: null,
        after: {
          public_code: created.publicCode,
          origin: "admin",
          buyer_type: input.buyerType,
          status,
          currency: orderCurrency,
          total,
        },
        data,
      };
    },
  });
}
