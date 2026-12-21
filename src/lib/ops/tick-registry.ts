/**
 * Registro canónico de los ticks internos (specs/ops §1).
 *
 * Es DATO tipado, no tabla: cero imports, cero I/O, sin variables de entorno y
 * sin referencias a las features (lo consumen scripts y tests sin arrastrar
 * `server-only` ni el pool). De acá derivan la config del scheduler
 * (`scripts/ops-tick-config.mjs`), la doc (`docs/ops/*`) y los tests de
 * integridad. Si un valor no está acá, no existe.
 */

/** Tipo de valor de un contador de `{ data }`: número, identificador o booleano. */
export type SuccessLeaf = "count" | "id" | "bool";
export type TickOwner = "checkout" | "antifraud" | "entrega" | "pagos" | "ops" | "proveedores";
export type SuccessShape = { readonly [key: string]: SuccessLeaf | SuccessShape | null };

/** Regla de lote: `limit` debe igualar la constante del worker (`source`). */
export type BatchRule = {
  readonly job: string;
  readonly limit: number;
  readonly source: string;
};

export type Overlap =
  | {
      readonly mode: "advisory-lock";
      readonly scope: "fixed";
      readonly key: number;
      readonly takenBy: "worker" | "handler";
    }
  | {
      readonly mode: "advisory-lock";
      readonly scope: "per-provider";
      readonly keyExpr: "hashtext('<provider>:tick')" | "hashtext('<provider>:sync')";
      readonly takenBy: "worker" | "handler";
    };

export type Cadence = {
  readonly minutes: number;
  readonly status: "proposed" | "dev-approved";
};

export type FailurePolicy = {
  readonly ok: readonly [200];
  readonly retry: "next-cadence";
  readonly noRetryOn: readonly [401, 403];
  readonly alertAfterMisses: 2;
};

export type HeartbeatSource = "jobs" | "provider_orders" | "provider_sync_runs";

export type Heartbeat = {
  readonly source: HeartbeatSource;
  readonly signals: readonly string[];
  readonly maxSilenceMinutes: number;
};

export type ActiveTick = {
  readonly status: "active";
  readonly id: string;
  readonly title: string;
  readonly owner: TickOwner;
  readonly route: `/api/${string}`;
  readonly method: "POST";
  readonly auth: "bearer:cron_secret";
  readonly cadence: Cadence;
  readonly timeoutSeconds: number;
  readonly durationBudgetSeconds: number;
  readonly batchLimit: readonly BatchRule[];
  readonly batchMode?: "retention-window";
  readonly queryBudget: 20 | "bounded-by-batch";
  readonly overlap: Overlap;
  readonly onOverlap: "200:skipped-locked" | "200:skipped";
  readonly providerParam?: "provider";
  readonly rateCap?: {
    readonly source: "provider_accounts.max_orders_per_minute";
    readonly enforcedBy: "tick";
    readonly cadenceAligned: true;
  };
  readonly failurePolicy: FailurePolicy;
  readonly successShape: SuccessShape;
  readonly heartbeat: Heartbeat;
};

export type ReservedTick = {
  readonly status: "reserved";
  readonly id: string;
  readonly kind: "sql" | "http";
  readonly owner: TickOwner;
  readonly purpose: string;
  readonly plannedRoute: string | null;
};

export type TickEntry = ActiveTick | ReservedTick;

/** Idéntica en los 7: el scheduler reintenta en la cadencia siguiente y alerta 2 misses. */
const FAILURE_POLICY: FailurePolicy = {
  ok: [200],
  retry: "next-cadence",
  noRetryOn: [401, 403],
  alertAfterMisses: 2,
};

export const TICK_REGISTRY = [
  {
    status: "active",
    id: "chat-auto-close-tick",
    title: "Chat: auto-cierre 24 h de conversaciones generales",
    owner: "ops",
    route: "/api/internal/jobs/chat-auto-close-tick",
    method: "POST",
    auth: "bearer:cron_secret",
    cadence: { minutes: 60, status: "dev-approved" },
    timeoutSeconds: 30,
    durationBudgetSeconds: 25,
    batchLimit: [
      {
        job: "chat.general_auto_close",
        limit: 200,
        source: "chat-auto-close.ts:CHAT_AUTO_CLOSE_BATCH_LIMIT",
      },
    ],
    queryBudget: "bounded-by-batch",
    overlap: { mode: "advisory-lock", scope: "fixed", key: 4249501, takenBy: "handler" },
    onOverlap: "200:skipped-locked",
    failurePolicy: FAILURE_POLICY,
    successShape: { closed: "count" },
    heartbeat: { source: "jobs", signals: [], maxSilenceMinutes: 120 },
  },
  {
    status: "active",
    id: "email-tick",
    title: "Outbox de correo transaccional (reembolso y pedidos)",
    owner: "checkout",
    route: "/api/internal/jobs/email-tick",
    method: "POST",
    auth: "bearer:cron_secret",
    cadence: { minutes: 15, status: "dev-approved" },
    timeoutSeconds: 30,
    durationBudgetSeconds: 30,
    batchLimit: [
      { job: "refund_state", limit: 10, source: "refund-state-email.ts:REFUND_EMAIL_TICK_LIMIT" },
      { job: "pedido.manual_pendiente", limit: 10, source: "order-email.ts:ORDER_EMAIL_TICK_LIMIT" },
      { job: "pedido.automatico_listo", limit: 10, source: "order-email.ts:ORDER_EMAIL_TICK_LIMIT" },
    ],
    queryBudget: "bounded-by-batch",
    overlap: { mode: "advisory-lock", scope: "fixed", key: 4247001, takenBy: "handler" },
    onOverlap: "200:skipped-locked",
    failurePolicy: FAILURE_POLICY,
    successShape: {
      claimed: "count",
      sent: "count",
      duplicated: "count",
      retried: "count",
      dead: "count",
      recovered: "count",
      correlationId: "id",
    },
    heartbeat: { source: "jobs", signals: ["email"], maxSilenceMinutes: 30 },
  },
  {
    status: "active",
    id: "fraud-tick",
    title: "Antifraude: evalúa order.paid y libera o retiene",
    owner: "antifraud",
    route: "/api/internal/jobs/fraud-tick",
    method: "POST",
    auth: "bearer:cron_secret",
    cadence: { minutes: 2, status: "dev-approved" },
    timeoutSeconds: 30,
    durationBudgetSeconds: 30,
    batchLimit: [{ job: "claim", limit: 20, source: "fraud-tick.ts:FRAUD_TICK_LIMIT" }],
    queryBudget: 20,
    overlap: { mode: "advisory-lock", scope: "fixed", key: 4242001, takenBy: "worker" },
    onOverlap: "200:skipped-locked",
    failurePolicy: FAILURE_POLICY,
    successShape: {
      claimed: "count",
      assessed: "count",
      released: "count",
      delayed: "count",
      retried: "count",
      failed: "count",
      purged: {
        registrationIpObservations: "count",
        deviceFingerprints: "count",
        checkoutDeviceContext: "count",
      },
      timedOut: "bool",
    },
    heartbeat: { source: "jobs", signals: ["post_payment", "fraud"], maxSilenceMinutes: 4 },
  },
  {
    status: "active",
    id: "fulfillment-tick",
    title: "Entrega: consume order.release y dispara el kick de proveedores",
    owner: "entrega",
    route: "/api/internal/jobs/fulfillment-tick",
    method: "POST",
    auth: "bearer:cron_secret",
    cadence: { minutes: 2, status: "dev-approved" },
    timeoutSeconds: 30,
    durationBudgetSeconds: 25,
    batchLimit: [
      { job: "order.release", limit: 5, source: "tick.ts:FULFILLMENT_TICK_LIMIT" },
    ],
    queryBudget: 20,
    overlap: { mode: "advisory-lock", scope: "fixed", key: 4245001, takenBy: "worker" },
    onOverlap: "200:skipped-locked",
    failurePolicy: FAILURE_POLICY,
    successShape: {
      claimed: "count",
      processed: "count",
      noop: "count",
      delivered: "count",
      failed: "count",
      awaitingManual: "count",
      providerIntents: "count",
      retried: "count",
      dead: "count",
      recovered: "count",
      alerts: { scanned: "count", alerted: "count", minutes: "count" },
      timedOut: "bool",
      providersWithNewIntents: "id",
      correlationId: "id",
      providerKicks: null,
    },
    heartbeat: { source: "jobs", signals: ["fulfillment"], maxSilenceMinutes: 4 },
  },
  {
    status: "active",
    id: "pagos-tick",
    title: "Pagos: expira pedidos vencidos y sondea Binance Pay",
    owner: "pagos",
    route: "/api/cron/pagos-tick",
    method: "POST",
    auth: "bearer:cron_secret",
    cadence: { minutes: 5, status: "dev-approved" },
    timeoutSeconds: 30,
    durationBudgetSeconds: 30,
    batchLimit: [
      { job: "order.expire", limit: 20, source: "expire-order.ts:EXPIRE_SWEEP_LIMIT" },
      { job: "binance.poll", limit: 20, source: "binance-poll.ts:20 (default, clamp 1..50)" },
    ],
    queryBudget: 20,
    overlap: { mode: "advisory-lock", scope: "fixed", key: 4248001, takenBy: "handler" },
    onOverlap: "200:skipped-locked",
    failurePolicy: FAILURE_POLICY,
    successShape: {
      expire: { claimed: "count", expired: "count", skipped: "count" },
      poll: { scanned: "count", confirmed: "count", skipped: "count" },
    },
    heartbeat: { source: "jobs", signals: ["checkout"], maxSilenceMinutes: 10 },
  },
  {
    status: "active",
    id: "purge-tick",
    title: "Purga de retención: sesiones, tokens y contacto de invitado",
    owner: "ops",
    route: "/api/internal/jobs/purge-tick",
    method: "POST",
    auth: "bearer:cron_secret",
    cadence: { minutes: 1440, status: "dev-approved" },
    timeoutSeconds: 30,
    durationBudgetSeconds: 30,
    batchLimit: [],
    batchMode: "retention-window",
    queryBudget: 20,
    overlap: { mode: "advisory-lock", scope: "fixed", key: 4249001, takenBy: "handler" },
    onOverlap: "200:skipped-locked",
    failurePolicy: FAILURE_POLICY,
    successShape: {
      sessions: "count",
      userTokens: "count",
      guestContact: "count",
      authAttempts: "count",
      skippedFunctions: "id",
      durationMs: "count",
      correlationId: "id",
    },
    heartbeat: { source: "jobs", signals: [], maxSilenceMinutes: 2880 },
  },
  {
    status: "active",
    id: "provider-sync",
    title: "Proveedores: sync de catálogo y saldo por proveedor",
    owner: "proveedores",
    route: "/api/internal/jobs/provider-sync",
    method: "POST",
    auth: "bearer:cron_secret",
    cadence: { minutes: 15, status: "dev-approved" },
    timeoutSeconds: 30,
    durationBudgetSeconds: 25,
    batchLimit: [{ job: "sync", limit: 1, source: "sync-catalog.ts (una corrida por proveedor)" }],
    queryBudget: "bounded-by-batch",
    overlap: {
      mode: "advisory-lock",
      scope: "per-provider",
      keyExpr: "hashtext('<provider>:sync')",
      takenBy: "worker",
    },
    onOverlap: "200:skipped",
    providerParam: "provider",
    failurePolicy: FAILURE_POLICY,
    successShape: {
      provider: "id",
      status: "id",
      reason: "id",
      itemsSeen: "count",
      itemsChanged: "count",
      missing: "count",
      propagated: "count",
      skippedPlans: "count",
      balance: "count",
      error: "id",
    },
    heartbeat: {
      source: "provider_sync_runs",
      signals: ["last-ok-age", "consecutive-failures"],
      maxSilenceMinutes: 30,
    },
  },
  {
    status: "active",
    id: "provider-tick",
    title: "Proveedores: drena intents con ritmo, breaker y edad máxima",
    owner: "proveedores",
    route: "/api/internal/jobs/provider-tick",
    method: "POST",
    auth: "bearer:cron_secret",
    cadence: { minutes: 1, status: "dev-approved" },
    timeoutSeconds: 30,
    durationBudgetSeconds: 25,
    batchLimit: [
      { job: "retry", limit: 50, source: "retry-pending-orders.ts:RETRY_BATCH_LIMIT" },
      { job: "expire", limit: 100, source: "provider-orders.ts:163 (LIMIT 100)" },
      { job: "purge", limit: 5000, source: "tick.ts:64-67 (purge_provider_requests(5000))" },
    ],
    queryBudget: "bounded-by-batch",
    overlap: {
      mode: "advisory-lock",
      scope: "per-provider",
      keyExpr: "hashtext('<provider>:tick')",
      takenBy: "worker",
    },
    onOverlap: "200:skipped-locked",
    providerParam: "provider",
    rateCap: {
      source: "provider_accounts.max_orders_per_minute",
      enforcedBy: "tick",
      cadenceAligned: true,
    },
    failurePolicy: FAILURE_POLICY,
    successShape: {
      provider: "id",
      locked: "bool",
      retry: {
        claimed: "count",
        created: "count",
        reconciled: "count",
        deferred: "count",
        failed: "count",
        unknown: "count",
        skipped: "count",
      },
      purged: "count",
      expired: "count",
      breaker: "id",
    },
    heartbeat: {
      source: "provider_orders",
      signals: ["backlog-age", "requires-action"],
      maxSilenceMinutes: 2,
    },
  },
] as const satisfies readonly TickEntry[];

/**
 * Clave de advisory lock de un tick con `scope:"fixed"`.
 * Un solo origen: la clave sale de la entrada, no de constantes sueltas.
 */
export function advisoryLockKey(id: string): number {
  const entry = TICK_REGISTRY.find((tick) => tick.id === id);
  if (!entry) throw new Error(`tick desconocido: ${id}`);
  if (entry.overlap.scope !== "fixed") throw new Error(`tick sin clave fija: ${id}`);
  return entry.overlap.key;
}
