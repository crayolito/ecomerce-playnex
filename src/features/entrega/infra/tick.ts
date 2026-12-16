import "server-only";
import type { Pool, PoolClient } from "pg";
import { newCorrelationId } from "../../../lib/errors/correlation";
import { insertAudit } from "../data/audit";
import type { Queryable } from "../data/db";
import {
  claimReleaseJobs,
  markJobDead,
  markJobDone,
  recoverStuckReleaseJobs,
  requeueJob,
  type ClaimedReleaseJob,
} from "../data/jobs";
import type { ProviderFulfillmentPort } from "../ports/provider-fulfillment-port";
import { alertStaleManual } from "../application/alert-stale-manual";
import { consumeRelease, type ReleaseOutcome } from "../application/consume-release";
import {
  releaseFulfillmentTickLock,
  tryAcquireFulfillmentTickLock,
} from "../infra/advisory-lock";

export const FULFILLMENT_TICK_LIMIT = 5;
/** Presupuesto del tick (design §2.1): corta y deja el resto al próximo. */
const TICK_BUDGET_MS = 25_000;
const STUCK_AFTER_MINUTES = 5;

export type FulfillmentTickResult = {
  locked: boolean;
  claimed: number;
  processed: number;
  noop: number;
  delivered: number;
  failed: number;
  awaitingManual: number;
  providerIntents: number;
  retried: number;
  dead: number;
  recovered: number;
  alerts: { scanned: number; alerted: number; minutes: number } | null;
  timedOut: boolean;
  /** Proveedores con intent nuevo en este tick: el caller dispara su tick YA. */
  providersWithNewIntents: string[];
  correlationId: string;
};

type TickDb = Queryable & { connect(): Promise<PoolClient> };
type DbPool = Pick<Pool, "connect" | "query">;

function safeError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.slice(0, 300);
}

function addOutcome(result: FulfillmentTickResult, outcome: ReleaseOutcome): void {
  if (outcome.kind === "noop") {
    result.noop += 1;
    return;
  }
  result.processed += 1;
  result.delivered += outcome.delivered;
  result.failed += outcome.failed;
  result.awaitingManual += outcome.awaitingManual;
  result.providerIntents += outcome.providerIntents;
  for (const provider of outcome.providersWithNewIntents) {
    if (!result.providersWithNewIntents.includes(provider)) {
      result.providersWithNewIntents.push(provider);
    }
  }
}

async function runJob(
  client: PoolClient,
  job: ClaimedReleaseJob,
  input: { now: Date; providerPort?: ProviderFulfillmentPort; correlationId: string },
): Promise<ReleaseOutcome> {
  await client.query("BEGIN");
  try {
    const orderId = job.payload.orderId;
    if (!orderId) throw new Error("payload sin orderId");
    const outcome = await consumeRelease(client, {
      payload: {
        orderId,
        paymentId: job.payload.paymentId ?? null,
        releasedAt: job.payload.releasedAt,
        via: job.payload.via,
      },
      providerPort: input.providerPort,
      correlationId: input.correlationId,
    });
    await markJobDone(client, job.id);
    await client.query("COMMIT");
    return outcome;
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch {
      /* manda el error original */
    }
    throw error;
  }
}

/**
 * Tick dedicado de Entrega (AC-S1/AC-S2): advisory lock propio → recupera jobs
 * colgados → reclama ≤5 `fulfillment/order.release` SKIP LOCKED → TX-Release por
 * job → alerta de `awaiting_manual` vencidos. Nunca llama APIs externas.
 */
export async function runFulfillmentTick(input: {
  db: DbPool;
  workerId: string;
  limit?: number;
  now?: Date;
  providerPort?: ProviderFulfillmentPort;
  correlationId?: string;
}): Promise<FulfillmentTickResult> {
  const now = input.now ?? new Date();
  const limit = input.limit ?? FULFILLMENT_TICK_LIMIT;
  const correlationId = input.correlationId ?? newCorrelationId();
  const result: FulfillmentTickResult = {
    locked: false,
    claimed: 0,
    processed: 0,
    noop: 0,
    delivered: 0,
    failed: 0,
    awaitingManual: 0,
    providerIntents: 0,
    retried: 0,
    dead: 0,
    recovered: 0,
    alerts: null,
    timedOut: false,
    providersWithNewIntents: [],
    correlationId,
  };

  const client = await (input.db as TickDb).connect();
  const startedAt = Date.now();
  try {
    if (!(await tryAcquireFulfillmentTickLock(client))) return result;
    result.locked = true;
    console.info(JSON.stringify({ type: "fulfillment.tick.start", correlationId }));

    result.recovered = await recoverStuckReleaseJobs(
      client,
      new Date(now.getTime() - STUCK_AFTER_MINUTES * 60_000),
    );

    const jobs = await claimReleaseJobs(client, {
      now,
      limit,
      workerId: input.workerId,
    });
    result.claimed = jobs.length;

    for (const job of jobs) {
      if (Date.now() - startedAt > TICK_BUDGET_MS) {
        result.timedOut = true;
        await requeueJob(client, job.id, {
          attempts: job.attempts,
          now,
          error: "tick budget agotado",
        });
        result.retried += 1;
        continue;
      }

      try {
        const outcome = await runJob(client, job, {
          now,
          providerPort: input.providerPort,
          correlationId,
        });
        addOutcome(result, outcome);
      } catch (error) {
        const message = safeError(error);
        const exhausted = job.attempts >= job.maxAttempts;
        if (exhausted) {
          await markJobDead(client, job.id, message);
          await insertAudit(client, {
            actorType: "system",
            actorUserId: null,
            action: "delivery.release.dead",
            entityType: "job",
            entityId: String(job.id),
            after: { correlationId },
            correlationId,
          });
          result.dead += 1;
          console.error(
            JSON.stringify({
              type: "fulfillment.release.dead",
              correlationId,
              jobId: job.id,
            }),
          );
        } else {
          await requeueJob(client, job.id, {
            attempts: job.attempts,
            now,
            error: message,
          });
          result.retried += 1;
        }
      }
    }

    try {
      result.alerts = await alertStaleManual(client, { correlationId });
    } catch (error) {
      console.error(
        JSON.stringify({
          type: "fulfillment.alerts.failed",
          correlationId,
          error: safeError(error),
        }),
      );
    }

    console.info(
      JSON.stringify({
        type: "fulfillment.tick.finish",
        correlationId,
        durationMs: Date.now() - startedAt,
        claimed: result.claimed,
        delivered: result.delivered,
        failed: result.failed,
      }),
    );
    return result;
  } finally {
    await releaseFulfillmentTickLock(client);
    client.release();
  }
}
