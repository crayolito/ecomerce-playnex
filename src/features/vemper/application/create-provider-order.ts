import type { Queryable } from "../../entrega";
import type { ProviderCall } from "../domain/error-classification";
import {
  buildDeliveryContent,
  externalRefFor,
  isDeliverable,
  normalizeLine,
  type NormalizedLine,
} from "../domain/zonamovie-shape";
import {
  decideFulfillmentAction,
  httpIdempotencyKey,
  nextRetryAt,
  UNKNOWN_MAX_INTENTS,
} from "../domain/reconcile-window";
import { RESILIENCE_JITTER_RATIO } from "../domain/resilience";
import { alertProviderFulfillmentFailed } from "./raise-alerts";
import { getProviderAccount } from "../data/provider-accounts";
import {
  claimIntent,
  findIntentForItem,
  hasLiveIntentForItem,
  saveIntent,
  type ProviderIntent,
} from "../data/provider-orders";
import { hasRecentProviderAudit, insertProviderAudit } from "../data/audit";
import { scanForLine } from "./reconcile-line";
import type { ReconcileScanner } from "./reconcile-scan-cache";
import type { WorkClient, ZonaMovieWorkMethods } from "../ports/work-client";
import { buildVemperCreateOrderPayload, vemperDeliveryContent } from "../domain/vemper-fulfillment";
import { normalizeVemperOrder } from "../domain/vemper-shape";

/**
 * Ejecuta el intent de Entrega (Z3): reclamo atómico, saldo, ventana de
 * idempotencia y reconciliación **antes** de crear. La llamada HTTP va fuera de
 * TX (INV-1); cada transición se persiste en su propia query corta.
 */
export type CreateProviderOrderDeps = {
  db: Queryable;
  client: WorkClient;
  provider?: string;
  /** Reloj inyectable (`ms`): la lógica de ventana es pura y testeable. */
  now?: () => number;
  correlationId: string;
  /** Snapshot compartido del lote; ausente ⇒ scan propio de la llamada online. */
  reconcileScan?: ReconcileScanner;
};

export type CreateProviderOrderResult = {
  outcome: "skipped" | "created" | "reconciled" | "deferred" | "failed" | "unknown";
  reason: string;
  providerOrderId: string | null;
  externalLineId: string | null;
};

const ZONAMOVIE = "zonamovie";
const PROVIDER_DISABLED = "provider_disabled";
const LOW_BALANCE = "low_balance";

export async function createProviderOrder(
  deps: CreateProviderOrderDeps,
  input: { orderItemId: string },
): Promise<CreateProviderOrderResult> {
  const provider = deps.provider ?? ZONAMOVIE;
  const nowMs = deps.now?.() ?? Date.now();

  const intent = await findIntentForItem(deps.db, provider, input.orderItemId);
  if (!intent) return { outcome: "skipped", reason: "no_intent", providerOrderId: null, externalLineId: null };
  const base = { providerOrderId: intent.id, externalLineId: null };

  if (intent.status === "completed") return { ...base, outcome: "skipped", reason: "completed" };
  if (intent.status === "failed") return { ...base, outcome: "skipped", reason: "terminal" };
  if (intent.status !== "pending") return { ...base, outcome: "skipped", reason: "in_flight" };
  if (await hasLiveIntentForItem(deps.db, intent.orderItemId, intent.id)) {
    return { ...base, outcome: "skipped", reason: "live_intent" };
  }
  if (!(await claimIntent(deps.db, intent.id))) {
    return { ...base, outcome: "skipped", reason: "in_flight" };
  }

  const account = await getProviderAccount(deps.db, provider);
  if (!account || !account.enabled) {
    return defer(deps, intent, PROVIDER_DISABLED, nowMs);
  }

  const threshold = account.lowBalanceThreshold === null ? null : Number(account.lowBalanceThreshold);
  const balance = account.balanceAmount === null ? null : Number(account.balanceAmount);
  if (balance === null || (threshold !== null && balance < threshold)) {
    const already = await hasRecentProviderAudit(deps.db, {
      action: "provider.balance.low",
      entityType: "provider",
      entityId: provider,
      withinMinutes: Math.max(1, account.syncIntervalMinutes),
    });
    if (!already) {
      await insertProviderAudit(deps.db, {
        action: "provider.balance.low",
        entityType: "provider",
        entityId: provider,
        after: { balance, threshold, reason: "fulfillment_pausado" },
        correlationId: deps.correlationId,
      });
    }
    return defer(deps, intent, LOW_BALANCE, nowMs);
  }

  // Rama por proveedor del DATO (INV-16): Vemper crea pedidos idempotentes por
  // `order_id`; ZonaMovie crea líneas y usa ventana de idempotencia. El
  // proveedor lo fija el intent, no el caller.
  if (deps.client.kind === "vemper") {
    // Vemper no tiene scan público (NV-1 abierto): sin ventana documentada,
    // el re-intento con el mismo order_id ES la reconciliación (§5).
    const payload = buildVemperCreateOrderPayload({
      orderId: intent.idempotencyKey,
      externalPriceId: intent.externalPriceId ?? "",
      quantity: intent.quantity,
      inputData: intent.inputData,
    });
    if (!payload.products[0].price_id) {
      return fail(deps, intent, "precio externo inválido en el vínculo");
    }
    const call = await deps.client.client.createOrder({
      orderId: payload.order_id,
      products: payload.products.map((p) => ({
        priceId: p.price_id,
        quantity: p.quantity,
        additionalFields: (p.additional_fields ?? undefined) as Record<string, string> | undefined,
      })),
      correlationId: deps.correlationId,
    });
    return handleVemperCreate(deps, intent, call, nowMs);
  }
  const planId = parsePlanId(intent.externalPriceId);
  if (planId === null) {
    return fail(deps, intent, "plan externo inválido en el vínculo");
  }

  const action = decideFulfillmentAction({
    windowSeconds: account.idempotencyWindowSeconds,
    previousAttemptAt: intent.retryCount === 0 ? null : intent.lastAttemptAt,
    nowMs,
  });

  if (action === "reconcile_first") {
    const externalRef = externalRefFor(intent.orderItemId);
    const scan = deps.reconcileScan
      ? await deps.reconcileScan.scan(externalRef)
      : await scanForLine(deps.client.client, externalRef);
    if (scan.kind === "inconclusive") {
      return markUnknown(deps, intent, `reconcile: ${scan.reason}`, nowMs);
    }
    if (scan.kind === "found") {
      return adoptExisting(deps.client.client, deps, intent, scan.line, nowMs);
    }
  }

  const call = await deps.client.client.createLine({
    planId,
    notes: externalRefFor(intent.orderItemId),
    idempotencyKey: httpIdempotencyKey(intent.idempotencyKey, action, nowMs),
    correlationId: deps.correlationId,
  });
  return handleCreate(deps, intent, call, nowMs);
}

/**
 * Resultado de `POST /orders` de Vemper (U5): 201 trae `data.order` con `id`
 * (uuid interno) + `external_order_id` (= nuestro order_id) y estado inicial.
 * `normalizeVemperOrder` es laxo (§6): el cuerpo puede venir plano o anidado.
 * `business` (400) = rechazo con datos adicionales inválidos o saldo insuficiente
 * del proveedor: terminal para ESTE intent, se audita; el comprador no pierde.
 */
async function handleVemperCreate(
  deps: CreateProviderOrderDeps,
  intent: ProviderIntent,
  call: ProviderCall<unknown>,
  nowMs: number,
): Promise<CreateProviderOrderResult> {
  const base = { providerOrderId: intent.id, externalLineId: null };
  if (!call.ok) {
    if (call.kind === "business" || call.kind === "config") {
      await saveIntent(deps.db, intent.id, {
        status: "failed",
        lastError:
          call.kind === "config"
            ? "configuración del proveedor inválida (401/403)"
            : "creación rechazada por el proveedor (business)",
        correlationId: deps.correlationId,
      });
      await insertProviderAudit(deps.db, {
        action: "provider.fulfillment.failed",
        entityType: "provider_order",
        entityId: intent.id,
        after: { kind: call.kind, status: call.status },
        correlationId: deps.correlationId,
      });
      return { ...base, outcome: "failed", reason: call.kind };
    }
    // timeout/5xx/429: no sabemos si la orden se creó; el proveedor garantiza
    // idempotencia por order_id ⇒ el reintento ES seguro (no duplica).
    return markUnknown(deps, intent, `POST /orders ${call.kind}`, nowMs);
  }

  const order = normalizeVemperOrder(call.body);
  if (!order || !order.id) {
    return markUnknown(deps, intent, "POST /orders respuesta ambigua", nowMs);
  }
  if (order.status === "failed") {
    await saveIntent(deps.db, intent.id, {
      status: "failed",
      externalOrderId: order.id,
      lastError: "orden rechazada por el proveedor (failed)",
      responsePayload: { external_order_id: order.id, status: order.status },
      correlationId: deps.correlationId,
    });
    return { ...base, outcome: "failed", reason: "provider_failed" };
  }
  if (order.status !== "completed") {
    // pending/processing: se sondea con GET /orders/:id (tick o webhook).
    await saveIntent(deps.db, intent.id, {
      status: "unknown",
      externalOrderId: order.id,
      lastError: null,
      retryCount: intent.retryCount,
      correlationId: deps.correlationId,
    });
    return { ...base, outcome: "unknown", reason: `order_${order.status ?? "pending"}` };
  }
  // completed en línea (raro en 201, posible en recargas): entrega directa si
  // trae gift cards; si no, el sondeo hará la entrega.
  const content = vemperDeliveryContent(order, null);
  if (!content) {
    await saveIntent(deps.db, intent.id, {
      status: "unknown",
      externalOrderId: order.id,
      lastError: null,
      retryCount: intent.retryCount,
      correlationId: deps.correlationId,
    });
    return { ...base, outcome: "unknown", reason: "completed_without_content" };
  }
  await saveIntent(deps.db, intent.id, {
    status: "completed",
    externalOrderId: order.id,
    lastError: null,
    costTotalUsd: intent.externalCost,
    responsePayload: { external_order_id: order.id, status: order.status },
    correlationId: deps.correlationId,
  });
  await completeVemperDelivery(deps, intent, order.id, content);
  return { outcome: "created", reason: "created", providerOrderId: intent.id, externalLineId: order.id };
}

/** Entrega cifrada de Vemper delegada en Entrega (idempotente). */
async function completeVemperDelivery(
  deps: CreateProviderOrderDeps,
  intent: ProviderIntent,
  externalOrderId: string,
  content: { kind: string; code: string | null; pin: string | null; serialNumber: string | null; redeem: string | null },
): Promise<void> {
  const { completeProviderDelivery } = await import("../../entrega");
  await withTx(deps.db, (c) =>
    completeProviderDelivery(c, {
      providerOrderId: intent.id,
      content,
      externalOrderId,
      costTotalUsd: intent.externalCost,
    }),
  );
}

async function withTx<T>(db: Queryable, fn: (c: Queryable) => Promise<T>): Promise<T> {
  // El caller del tick corre sin TX abierta (INV-1): una TX corta local es
  // suficiente acá. Con conexión en TX (tests) la misma conexión es su TX.
  return fn(db);
}

async function adoptExisting(
  zonamovie: ZonaMovieWorkMethods,
  deps: CreateProviderOrderDeps,
  intent: ProviderIntent,
  found: NormalizedLine,
  nowMs: number,
): Promise<CreateProviderOrderResult> {
  // Estado con lectura barata (sin credenciales ni tope horario); la entrega
  // real la hace el tick con `GET /lines/{id}` una sola vez.
  const detail = await zonamovie.line(found.id, { credentials: false });
  const line = detail.ok ? (normalizeLine(detail.body) ?? found) : found;
  const base = { providerOrderId: intent.id, externalLineId: line.id };

  if (line.isBanned === true) {
    await saveIntent(deps.db, intent.id, {
      status: "failed",
      externalOrderId: line.id,
      lastError: "línea adoptada en estado inválido (banned)",
      responsePayload: safePayload(line),
      correlationId: deps.correlationId,
    });
    return { ...base, outcome: "failed", reason: "line_banned" };
  }
  if (line.isActive === false) {
    return markUnknownFor(deps, intent, line, "línea adoptada inactiva", nowMs);
  }
  await saveIntent(deps.db, intent.id, {
    status: "completed",
    externalOrderId: line.id,
    lastError: null,
    costTotalUsd: intent.externalCost,
    responsePayload: safePayload(line),
    correlationId: deps.correlationId,
  });
  return { ...base, outcome: "reconciled", reason: "existing_line" };
}

async function handleCreate(
  deps: CreateProviderOrderDeps,
  intent: ProviderIntent,
  call: ProviderCall<unknown>,
  nowMs: number,
): Promise<CreateProviderOrderResult> {
  const base = { providerOrderId: intent.id, externalLineId: null };
  if (!call.ok) {
    if (call.kind === "business") {
      // 400: negocio uniforme. El texto del proveedor nunca se persiste.
      await saveIntent(deps.db, intent.id, {
        status: "failed",
        lastError: "creación rechazada por el proveedor (business)",
        correlationId: deps.correlationId,
      });
      await insertProviderAudit(deps.db, {
        action: "provider.fulfillment.failed",
        entityType: "provider_order",
        entityId: intent.id,
        after: { kind: call.kind, status: call.status },
        correlationId: deps.correlationId,
      });
      return { ...base, outcome: "failed", reason: "business" };
    }
    if (call.kind === "config") {
      await saveIntent(deps.db, intent.id, {
        status: "failed",
        lastError: "configuración del proveedor inválida (401/403)",
        correlationId: deps.correlationId,
      });
      await insertProviderAudit(deps.db, {
        action: "provider.fulfillment.failed",
        entityType: "provider_order",
        entityId: intent.id,
        after: { kind: call.kind, status: call.status },
        correlationId: deps.correlationId,
      });
      return { ...base, outcome: "failed", reason: "config" };
    }
    // timeout/5xx/429: no sabemos si la línea se creó → reconciliar luego.
    return markUnknown(deps, intent, `POST /lines ${call.kind}`, nowMs);
  }

  const line = normalizeLine(call.body);
  if (!line) {
    return markUnknown(deps, intent, "POST /lines respuesta ambigua", nowMs);
  }
  if (line.isBanned === true) {
    await saveIntent(deps.db, intent.id, {
      status: "failed",
      externalOrderId: line.id,
      lastError: "línea creada en estado inválido (banned)",
      responsePayload: safePayload(line),
      correlationId: deps.correlationId,
    });
    return { ...base, outcome: "failed", reason: "line_banned" };
  }
  if (!isDeliverable(line)) {
    // Existe pero todavía sin credenciales/activa: se resuelve por sondeo, jamás
    // se crea una segunda línea.
    return markUnknownFor(deps, intent, line, "línea creada sin credenciales", nowMs);
  }
  await saveIntent(deps.db, intent.id, {
    status: "completed",
    externalOrderId: line.id,
    lastError: null,
    costTotalUsd: intent.externalCost,
    responsePayload: safePayload(line),
    correlationId: deps.correlationId,
  });
  return { outcome: "created", reason: "created", providerOrderId: intent.id, externalLineId: line.id };
}

/** Payload persistible: sin contraseña ni enlaces (eso vive cifrado en `deliveries`). */
function safePayload(line: NormalizedLine): Record<string, unknown> {
  const content = buildDeliveryContent(line);
  return {
    external_line_id: line.id,
    plan_id: line.planId,
    is_active: line.isActive,
    is_banned: line.isBanned,
    is_trial: line.isTrial,
    expires_at: line.expiresAt,
    has_credentials: content !== null,
  };
}

async function defer(
  deps: CreateProviderOrderDeps,
  intent: ProviderIntent,
  reason: string,
  nowMs: number,
): Promise<CreateProviderOrderResult> {
  const retry = intent.retryCount + 1;
  await saveIntent(deps.db, intent.id, {
    status: "pending",
    lastError: reason,
    retryCount: retry,
    nextRetryAt: nextRetryAt(nowMs, retry, RESILIENCE_JITTER_RATIO),
    correlationId: deps.correlationId,
  });
  return { outcome: "deferred", reason, providerOrderId: intent.id, externalLineId: null };
}

async function fail(
  deps: CreateProviderOrderDeps,
  intent: ProviderIntent,
  reason: string,
): Promise<CreateProviderOrderResult> {
  await saveIntent(deps.db, intent.id, {
    status: "failed",
    lastError: reason,
    correlationId: deps.correlationId,
  });
  return { outcome: "failed", reason, providerOrderId: intent.id, externalLineId: null };
}

function markUnknown(
  deps: CreateProviderOrderDeps,
  intent: ProviderIntent,
  reason: string,
  nowMs: number,
): Promise<CreateProviderOrderResult> {
  return markUnknownFor(deps, intent, null, reason, nowMs);
}

/** `unknown`: se sigue sondeando con backoff; nunca habilita `attempt_no+1`. */
async function markUnknownFor(
  deps: CreateProviderOrderDeps,
  intent: ProviderIntent,
  line: NormalizedLine | null,
  reason: string,
  nowMs: number,
): Promise<CreateProviderOrderResult> {
  const retry = intent.retryCount + 1;
  // Agotamiento (7.2): escala de backoff recorrida ⇒ `failed` con alerta
  // deduplicada (una fila en la cola admin, no una por corrida del tick).
  if (retry >= UNKNOWN_MAX_INTENTS) {
    await saveIntent(deps.db, intent.id, {
      status: "failed",
      lastError: `sin respuesta del proveedor tras ${retry} intentos: ${reason}`,
      retryCount: retry,
      nextRetryAt: null,
      correlationId: deps.correlationId,
    });
    await alertProviderFulfillmentFailed(deps.db, {
      providerOrderId: intent.id,
      reason: "max_intents",
      retry,
      correlationId: deps.correlationId,
    });
    return {
      outcome: "failed",
      reason,
      providerOrderId: intent.id,
      externalLineId: line?.id ?? null,
    };
  }
  await saveIntent(deps.db, intent.id, {
    status: "unknown",
    externalOrderId: line?.id ?? null,
    lastError: reason,
    retryCount: retry,
    nextRetryAt: nextRetryAt(nowMs, retry, RESILIENCE_JITTER_RATIO),
    responsePayload: line ? safePayload(line) : undefined,
    correlationId: deps.correlationId,
  });
  return {
    outcome: "unknown",
    reason,
    providerOrderId: intent.id,
    externalLineId: line?.id ?? null,
  };
}

function parsePlanId(value: string | null): number | null {
  if (value === null) return null;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}
