import { createHash } from "node:crypto";
import { z } from "zod";
import { getPool } from "../../../../../../../lib/db/pool";
import { requestIdsFromRequest } from "../../../../../../../lib/errors/correlation";
import {
  RATE_LIMITED,
  VALIDATION_FAILED,
  WALLET_TOPUP_NOT_FOUND,
} from "../../../../../../../lib/errors/codes";
import { BusinessError } from "../../../../../../../lib/errors/problem";
import {
  requestProblemResponse,
  withRequestCorrelation,
} from "../../../../../../../lib/errors/route-response";
import { consoleSecuritySink } from "../../../../../../../lib/log/security-event";
import { resolveClientIp } from "../../../../../../../lib/net/client-ip";
import {
  assertRateLimit,
  CHECKOUT_RL,
} from "../../../../../../../features/checkout/lib/rate-limit";
import type {
  BinanceSyncResultValue,
  BinanceSyncSummary,
} from "../../../../../../../features/checkout/lib/contract";
import { syncBinanceSapiPayments } from "../../../../../../../features/payments/lib/binance-sapi-sync";
import { readWalletTopupByToken } from "../../../../../../../features/payments/lib/wallet-topup";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const INSTANCE = "/api/wallet/topups/[token]/binance/sync";
const NO_STORE = {
  "cache-control": "no-store",
  "referrer-policy": "no-referrer",
} as const;

const walletTopupSyncRequestSchema = z.strictObject({
  manual: z.boolean().optional(),
});

function problem(error: unknown, request: Request): Response {
  return requestProblemResponse({
    error,
    request,
    instance: INSTANCE,
    event: "wallet_topups.binance_sync.failed",
    headers: NO_STORE,
  });
}

function validationFields(
  issues: ReadonlyArray<{ path: ReadonlyArray<PropertyKey>; code: string }>,
): Record<string, string[]> | undefined {
  if (issues.length === 0) return undefined;
  const fields: Record<string, string[]> = {};
  for (const issue of issues) {
    const field =
      issue.path.length > 0
        ? issue.path.map((part) => String(part)).join(".")
        : "body";
    const list = fields[field] ?? [];
    list.push(issue.code);
    fields[field] = list;
  }
  return fields;
}

function invalidBody(
  request: Request,
  fields?: Record<string, string[]>,
): Response {
  return requestProblemResponse({
    error: new BusinessError(
      VALIDATION_FAILED,
      undefined,
      requestIdsFromRequest(request).correlationId,
      fields,
    ),
    request,
    instance: INSTANCE,
    event: "wallet_topups.binance_sync.failed",
    headers: NO_STORE,
  });
}

function logSecurity(
  event: "rate_limited" | "authz_denied",
  ip: string,
): void {
  consoleSecuritySink({
    event,
    action: "wallet_topups.binance_sync",
    userId: null,
    ip: ip === "unknown" ? null : ip,
    at: new Date().toISOString(),
  });
}

function tokenRateKey(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex").slice(0, 32);
}

/**
 * `POST /api/wallet/topups/[token]/binance/sync` — verificación SAPI de una
 * recarga (S5). El token es la única autorización; token inválido/desconocido
 * responde el mismo 404 genérico. Solo consulta Binance si la recarga sigue
 * `created`/`pending`; el resultado de SAPI viaja en `binanceSync` y un fallo
 * de verificación no rompe el poll (HTTP 200).
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ token: string }> },
): Promise<Response> {
  let raw: unknown = {};
  try {
    const body = await request.text();
    raw = body.trim() === "" ? {} : JSON.parse(body);
  } catch {
    return invalidBody(request);
  }

  const parsed = walletTopupSyncRequestSchema.safeParse(raw);
  if (!parsed.success) {
    return invalidBody(request, validationFields(parsed.error.issues));
  }

  try {
    const { token } = await context.params;
    const ip = resolveClientIp(request) ?? "unknown";
    try {
      assertRateLimit(CHECKOUT_RL.binanceSync(tokenRateKey(token), ip));
    } catch (error) {
      if (error instanceof BusinessError && error.code === RATE_LIMITED) {
        logSecurity("rate_limited", ip);
      }
      throw error;
    }

    const db = getPool();
    let topup: Awaited<ReturnType<typeof readWalletTopupByToken>>;
    try {
      topup = await readWalletTopupByToken(db, token);
    } catch (error) {
      if (error instanceof BusinessError && error.code === WALLET_TOPUP_NOT_FOUND) {
        logSecurity("authz_denied", ip);
      }
      throw error;
    }

    const manual = parsed.data.manual === true;
    let result: BinanceSyncResultValue = "throttled";
    if (topup.status === "created" || topup.status === "pending") {
      const sync = await syncBinanceSapiPayments({
        pool: db,
        manual,
        correlationId: requestIdsFromRequest(request).correlationId,
      });
      result = sync.result;
      topup = await readWalletTopupByToken(db, token);
    }

    const binanceSync: BinanceSyncSummary = { result, manual };

    return withRequestCorrelation(
      Response.json(
        {
          data: {
            topup,
            binanceSync,
          },
        },
        { status: 200, headers: NO_STORE },
      ),
      request,
    );
  } catch (error) {
    return problem(error, request);
  }
}
