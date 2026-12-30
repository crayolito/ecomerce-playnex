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
import type { ProviderWorkMethods } from "../ports/provider-types";
import { normalizeDecimal4 } from "../domain/provider-shape";
import { extractCentralOneCodes, normalizeCentralOneOrder } from "../domain/centralone-shape";
import { extractHexzCodes, normalizeHexzOrder } from "../domain/hexz-shape";
import {
  actionRequiredReasonFor,
  buildProviderDeliveryContent,
  isOrderDelivered,
  orderExpectsCodes,
  pickOrderLine,
  stableFailureCode,
  terminalFailureCodeFor,
} from "../domain/provider-order-decision";
import { completeProviderDelivery, failProviderDelivery } from "../../entrega";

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

  // Rama por proveedor del DATO (INV-16): Central One / Hexz crean órdenes
  // idempotentes por `Idempotency-Key`; ZonaMovie crea líneas y usa ventana de
  // idempotencia. El proveedor lo fija el intent, no el caller.
  if (deps.client.kind === "centralone" || deps.client.kind === "hexz") {
    return createProviderApiOrder(deps.client.kind, deps.client.client, deps, intent, nowMs);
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
 * Creación de orden en Central One / Hexz (S4): `Idempotency-Key` = intent,
 * `expected_unit_price` / `max_unit_price` = costo del espejo. Un 409
 * `price_changed` NO se acepta solo: ítem fallido, pedido con atención y motivo
 * estable. Timeout/5xx/429 ⇒ `unknown` y el siguiente intento reusa la misma
 * Idempotency-Key (reconciliación sin duplicar).
 */
async function createProviderApiOrder(
  kind: "centralone" | "hexz",
  client: ProviderWorkMethods,
  deps: CreateProviderOrderDeps,
  intent: ProviderIntent,
  nowMs: number,
): Promise<CreateProviderOrderResult> {
  const base = { providerOrderId: intent.id, externalLineId: null };
  const externalPriceId = intent.externalPriceId;
  if (!externalPriceId) {
    return failProviderApi(deps, intent, "precio externo inválido en el vínculo", null);
  }
  const expectedUnitPrice = normalizeDecimal4(intent.externalCost);
  if (!expectedUnitPrice || Number(expectedUnitPrice) <= 0) {
    return failProviderApi(deps, intent, "precio externo inválido en el vínculo", null);
  }

  const call = await client.createOrder({
    idempotencyKey: intent.idempotencyKey,
    items: [
      {
        catalogItemId: externalPriceId,
        quantity: intent.quantity,
        targetPayload: intent.inputData,
        expectedUnitPrice,
      },
    ],
    note: `playnex:${intent.orderItemId}`,
    correlationId: deps.correlationId,
  });

  if (!call.ok) {
    if (call.kind === "business") {
      const detail = (call.detail ?? "").toLowerCase();
      let code = stableFailureCode(call.detail, call.status);
      if (call.status === 409 && detail.includes("price_changed")) code = "price_changed";
      const failed = await failProviderApi(deps, intent, code, null);
      await saveIntent(deps.db, intent.id, {
        responsePayload: {
          status: call.status,
          reason: code,
          edge: "create",
        },
        correlationId: deps.correlationId,
      });
      return failed;
    }
    if (call.kind === "config") {
      return failProviderConfig(deps, intent);
    }
    return markUnknown(deps, intent, `POST /orders ${call.kind}`, nowMs);
  }

  const order =
    kind === "centralone"
      ? normalizeCentralOneOrder(call.body)
      : normalizeHexzOrder(call.body);
  if (!order.id && !order.referenceCode) {
    return markUnknown(deps, intent, "POST /orders respuesta ambigua", nowMs);
  }
  const externalId = order.id ?? order.referenceCode ?? null;
  const line = pickOrderLine(order, intent);

  const required = actionRequiredReasonFor(order);
  if (required) {
    await markRequiresActionCreate(deps, intent, required, externalId);
    return { ...base, outcome: "failed", reason: required, externalLineId: externalId };
  }

  const failureCode = terminalFailureCodeFor(order, line);
  if (failureCode) {
    const failed = await failProviderApi(deps, intent, failureCode, externalId);
    await saveIntent(deps.db, intent.id, {
      responsePayload: { external_order_id: externalId, status: order.status, reason: failureCode },
      correlationId: deps.correlationId,
    });
    return { ...failed, externalLineId: externalId };
  }

  if (!isOrderDelivered(order, line)) {
    await saveIntent(deps.db, intent.id, {
      status: "unknown",
      externalOrderId: externalId,
      lastError: null,
      retryCount: intent.retryCount,
      nextRetryAt: new Date(nowMs),
      responsePayload: { external_order_id: externalId, status: order.status },
      correlationId: deps.correlationId,
    });
    return {
      ...base,
      outcome: "unknown",
      reason: `order_${order.status ?? "pending"}`,
      externalLineId: externalId,
    };
  }

  let codes: string[] = [...(line?.codes ?? []), ...order.codes];
  if (orderExpectsCodes(order, line)) {
    if (typeof client.getOrderCodes === "function" && externalId) {
      const codesCall = await client.getOrderCodes(externalId);
      if (!codesCall.ok) {
        if (
          codesCall.kind === "transient" ||
          codesCall.kind === "timeout" ||
          codesCall.kind === "rate_limited"
        ) {
          await saveIntent(deps.db, intent.id, {
            status: "unknown",
            externalOrderId: externalId,
            lastError: `GET /orders/{id}/codes ${codesCall.kind}`,
            retryCount: intent.retryCount,
            nextRetryAt: new Date(nowMs),
            correlationId: deps.correlationId,
          });
          return { ...base, outcome: "unknown", reason: "codes_pending", externalLineId: externalId };
        }
        await markRequiresActionCreate(deps, intent, "codes_unavailable", externalId);
        return {
          ...base,
          outcome: "failed",
          reason: "codes_unavailable",
          externalLineId: externalId,
        };
      }
      const extracted =
        kind === "centralone"
          ? extractCentralOneCodes(codesCall.body)
          : extractHexzCodes(codesCall.body);
      if (extracted.length > 0) codes = extracted;
    }
    codes = Array.from(new Set(codes));
    if (codes.length === 0) {
      await saveIntent(deps.db, intent.id, {
        status: "unknown",
        externalOrderId: externalId,
        lastError: "orden completed sin códigos todavía",
        retryCount: intent.retryCount,
        nextRetryAt: new Date(nowMs),
        correlationId: deps.correlationId,
      });
      return { ...base, outcome: "unknown", reason: "no_codes", externalLineId: externalId };
    }
  }

  const content = buildProviderDeliveryContent(codes);
  await withTx(deps.db, (c) =>
    completeProviderDelivery(c, {
      providerOrderId: intent.id,
      content,
      externalOrderId: externalId,
      costTotalUsd: intent.externalCost,
    }),
  );
  await saveIntent(deps.db, intent.id, {
    externalOrderId: externalId,
    lastError: null,
    responsePayload: { external_order_id: externalId, status: order.status },
    correlationId: deps.correlationId,
  });
  return {
    outcome: "created",
    reason: "created",
    providerOrderId: intent.id,
    externalLineId: externalId,
  };
}

async function failProviderApi(
  deps: CreateProviderOrderDeps,
  intent: ProviderIntent,
  reason: string,
  externalOrderId: string | null,
): Promise<CreateProviderOrderResult> {
  await withTx(deps.db, async (c) => {
    await failProviderDelivery(c, {
      providerOrderId: intent.id,
      reason,
      externalOrderId,
      status: "failed",
    });
    await saveIntent(c, intent.id, {
      status: "failed",
      externalOrderId,
      lastError: reason,
      nextRetryAt: null,
      correlationId: deps.correlationId,
    });
    await insertProviderAudit(c, {
      action: "provider.fulfillment.failed",
      entityType: "provider_order",
      entityId: intent.id,
      after: { reason, provider: intent.provider },
      correlationId: deps.correlationId,
    });
  });
  return { outcome: "failed", reason, providerOrderId: intent.id, externalLineId: externalOrderId };
}

async function failProviderConfig(
  deps: CreateProviderOrderDeps,
  intent: ProviderIntent,
): Promise<CreateProviderOrderResult> {
  await withTx(deps.db, async (c) => {
    await failProviderDelivery(c, {
      providerOrderId: intent.id,
      reason: "config",
      externalOrderId: null,
      status: "failed",
    });
    await saveIntent(c, intent.id, {
      status: "failed",
      lastError: "configuración del proveedor inválida (401/403)",
      nextRetryAt: null,
      correlationId: deps.correlationId,
    });
    await insertProviderAudit(c, {
      action: "provider.fulfillment.failed",
      entityType: "provider_order",
      entityId: intent.id,
      after: { kind: "config", provider: intent.provider },
      correlationId: deps.correlationId,
    });
  });
  return { outcome: "failed", reason: "config", providerOrderId: intent.id, externalLineId: null };
}

async function markRequiresActionCreate(
  deps: CreateProviderOrderDeps,
  intent: ProviderIntent,
  reason: string,
  externalOrderId: string | null,
): Promise<void> {
  await withTx(deps.db, async (c) => {
    await failProviderDelivery(c, {
      providerOrderId: intent.id,
      reason,
      externalOrderId,
      status: "requires_action",
    });
    await saveIntent(c, intent.id, {
      externalOrderId,
      lastError: reason,
      nextRetryAt: null,
      correlationId: deps.correlationId,
      responsePayload: { external_order_id: externalOrderId, reason },
    });
    await insertProviderAudit(c, {
      action: "provider.order.requires_action",
      entityType: "provider_order",
      entityId: intent.id,
      after: { reason, provider: intent.provider },
      correlationId: deps.correlationId,
    });
  });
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
