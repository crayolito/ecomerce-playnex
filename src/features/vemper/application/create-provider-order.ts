import type { Queryable } from "../../entrega/data/db";
import type { ZonaMovieClient } from "../ports/zonamovie-client";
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
} from "../domain/reconcile-window";
import { RESILIENCE_JITTER_RATIO } from "../domain/resilience";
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

/**
 * Ejecuta el intent de Entrega (Z3): reclamo atómico, saldo, ventana de
 * idempotencia y reconciliación **antes** de crear. La llamada HTTP va fuera de
 * TX (INV-1); cada transición se persiste en su propia query corta.
 */
export type CreateProviderOrderDeps = {
  db: Queryable;
  client: Pick<ZonaMovieClient, "lines" | "line" | "createLine">;
  provider?: string;
  /** Reloj inyectable (`ms`): la lógica de ventana es pura y testeable. */
  now?: () => number;
  correlationId: string;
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
      });
    }
    return defer(deps, intent, LOW_BALANCE, nowMs);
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
    const scan = await scanForLine(deps.client, externalRefFor(intent.orderItemId));
    if (scan.kind === "inconclusive") {
      return markUnknown(deps, intent, `reconcile: ${scan.reason}`, nowMs);
    }
    if (scan.kind === "found") {
      return adoptExisting(deps, intent, scan.line, nowMs);
    }
  }

  const call = await deps.client.createLine({
    planId,
    notes: externalRefFor(intent.orderItemId),
    idempotencyKey: httpIdempotencyKey(intent.idempotencyKey, action, nowMs),
    correlationId: deps.correlationId,
  });
  return handleCreate(deps, intent, call, nowMs);
}

async function adoptExisting(
  deps: CreateProviderOrderDeps,
  intent: ProviderIntent,
  found: NormalizedLine,
  nowMs: number,
): Promise<CreateProviderOrderResult> {
  // Estado con lectura barata (sin credenciales ni tope horario); la entrega
  // real la hace el tick con `GET /lines/{id}` una sola vez.
  const detail = await deps.client.line(found.id, { credentials: false });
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
