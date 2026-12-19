import type { Queryable } from "../data/db";
import { insertAudit } from "../data/audit";
import { insertProviderIntent } from "../data/provider-orders";
import {
  claimItem,
  listItemStatusesByOrder,
  lockItemsByOrder,
  setItemFailed,
} from "../data/order-items";
import {
  applyOrderState,
  lockOrderForUpdate,
  markOrderFulfilling,
} from "../data/orders";
import { planItem } from "../domain/delivery-plan";
import { nextOrderState } from "../domain/order-state";
import { FAILURE_REASON, type FulfillmentType } from "../domain/types";
import {
  unavailableProviderPort,
  type ProviderFulfillmentPort,
} from "../ports/provider-fulfillment-port";
import { deliverOwnStock } from "./deliver-own-stock";
import { markAwaitingManual } from "./mark-awaiting-manual";
import {
  maybeEnqueueAutomaticReady,
  maybeEnqueueManualPending,
} from "./maybe-enqueue-order-email";

export type ReleasePayload = {
  orderId: string;
  paymentId?: string | null;
  releasedAt?: string;
  via?: string;
};

export type ReleaseOutcome = {
  kind: "noop" | "processed";
  delivered: number;
  failed: number;
  awaitingManual: number;
  skipped: number;
  providerIntents: number;
  /** Proveedores con intent nuevo en esta release (sin repetir): para el kick. */
  providersWithNewIntents: string[];
};

function emptyOutcome(kind: ReleaseOutcome["kind"]): ReleaseOutcome {
  return {
    kind,
    delivered: 0,
    failed: 0,
    awaitingManual: 0,
    skipped: 0,
    providerIntents: 0,
    providersWithNewIntents: [],
  };
}

const DELIVERABLE_FROM = ["pending", "reserved"] as const;

/**
 * TX-Release (design §6.1). Debe ejecutarse dentro de una TX ya abierta.
 * No hace llamadas externas: deja intents `provider_orders(pending)`.
 */
export async function consumeRelease(
  db: Queryable,
  input: {
    payload: ReleasePayload;
    providerPort?: ProviderFulfillmentPort;
    correlationId?: string | null;
  },
): Promise<ReleaseOutcome> {
  const order = await lockOrderForUpdate(db, input.payload.orderId);
  if (!order) throw new Error("order.release: pedido inexistente");
  if (order.status !== "paid" && order.status !== "fulfilling") {
    return emptyOutcome("noop");
  }

  const outcome = emptyOutcome("processed");
  const via = typeof input.payload.via === "string" ? input.payload.via : "unknown";

  if (order.status === "paid") {
    await markOrderFulfilling(db, order.id);
    await insertAudit(db, {
      actorType: "system",
      actorUserId: null,
      action: "order.fulfilling",
      entityType: "order",
      entityId: order.id,
      after: { via },
      correlationId: input.correlationId ?? null,
    });
  }

  const items = await lockItemsByOrder(db, order.id);
  const port = input.providerPort ?? unavailableProviderPort;

  for (const item of items) {
    const plan = planItem(item);

    if (plan.kind === "skip") {
      outcome.skipped += 1;
      continue;
    }

    if (plan.kind === "fail") {
      if (await setItemFailed(db, item.id, plan.code)) outcome.failed += 1;
      continue;
    }

    if (plan.kind === "manual" || plan.kind === "manual_stock") {
      if (await markAwaitingManual(db, item.id)) outcome.awaitingManual += 1;
      continue;
    }

    if (!(await claimItem(db, item.id, [...DELIVERABLE_FROM], "processing"))) {
      outcome.skipped += 1;
      continue;
    }

    if (plan.kind === "own_stock") {
      const delivered = await deliverOwnStock(db, item);
      if (delivered.kind === "delivered") outcome.delivered += 1;
      if (delivered.kind === "failed") outcome.failed += 1;
      if (delivered.kind === "noop") outcome.skipped += 1;
      continue;
    }

    // provider_*: el intent se escribe aquí; la ejecución HTTP es del proveedor.
    const provider = item.provider;
    if (!provider) {
      // A-2: sin proveedor resoluble no se adivina; el ítem falla tipado.
      if (await setItemFailed(db, item.id, FAILURE_REASON.providerVariantMissing)) {
        outcome.failed += 1;
      }
      continue;
    }

    if (!port.isAvailable(provider)) {
      await setItemFailed(db, item.id, FAILURE_REASON.providerUnavailable);
      outcome.failed += 1;
      continue;
    }
    const inserted = await insertProviderIntent(db, {
      orderItemId: item.id,
      variantId: item.variantId,
      idempotencyKey: `${item.id}-1`,
    });
    if (inserted) {
      outcome.providerIntents += 1;
      if (!outcome.providersWithNewIntents.includes(provider)) {
        outcome.providersWithNewIntents.push(provider);
      }
    }
  }

  const statuses = await listItemStatusesByOrder(db, order.id);
  const next = nextOrderState(
    order.status === "paid" ? "fulfilling" : order.status,
    statuses.map((row) => ({ status: row.status })),
  );
  if (next.kind === "transition") {
    await applyOrderState(db, order.id, next);
  } else if (statuses.some((row) => row.status === "failed")) {
    await applyOrderState(db, order.id, {
      status: "fulfilling",
      setCompletedAt: false,
      raiseAttention: true,
    });
  }

  // Outbox de correo en la MISMA TX (AC-EM-16/17): si la release revierte, no
  // queda job. El criterio sale de `order_items`, no del `outcome`.
  await maybeEnqueueManualPending(db, order.id);
  await maybeEnqueueAutomaticReady(db, order.id);

  return outcome;
}

/** Tipos de fulfillment soportados (evita strings mágicos en tests). */
export const FULFILLMENT_TYPES: readonly FulfillmentType[] = [
  "own_stock",
  "manual_chat",
  "provider_code",
  "provider_topup",
];
