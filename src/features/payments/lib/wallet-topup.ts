import "server-only";
import { isIP } from "node:net";
import type { Pool, PoolClient } from "pg";
import {
  ACCESS_NOT_ALLOWED,
  FORBIDDEN,
  FX_RATE_MISSING,
  PAYMENT_METHOD_DISABLED,
  WALLET_TOPUP_DAILY_LIMIT,
  WALLET_TOPUP_INVALID_AMOUNT,
  WALLET_TOPUP_NOT_FOUND,
  WALLET_TOPUP_REVIEW_PENDING,
} from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import { describeError, logEvent } from "../../../lib/log/app-log";
import {
  generateOpaqueToken,
  hashOpaqueToken,
} from "../../../lib/tokens/opaque-token";
import { isIpBlocked } from "../../antifraud/data/blocked-lists";
import { loadFraudSettings } from "../../antifraud/data/fraud-settings";
import { fixedQrViewFromSnapshot } from "../../checkout/lib/fixed-qr-view";
import type { FixedQrView } from "../../checkout/lib/contract";
import { loadLatestUsdToBobRate, type Queryable } from "../../product-detail/lib/price-fx";
import { getCachedPublishedPaymentQr } from "../application/published-payment-qr-cache";
import { allocateBinanceSapiTopupCharge } from "./binance-sapi-charge";
import type { RandomInt } from "./binance-sapi-amount";
import { normalizeExpectedAmount } from "./payment-amount";
import {
  parseTopupAmountBob,
  quoteBaseUsdt,
  validateTopupAmountBob,
  validateTopupAmountUsd,
  WALLET_TOPUP_TTL_MS,
  wouldExceedDailyTopupLimit,
  type TopupStatus,
} from "../domain/wallet-topup";

export type WalletTopupView = {
  status: TopupStatus;
  amountBob: string;
  baseUsdt: string;
  amountUsdtExpected: string;
  fxRateToBob: string;
  noteCode: string;
  expiresAt: string;
  createdAt: string;
  confirmedAt: string | null;
  fixedQr: FixedQrView | null;
  failureReason: string | null;
  reviewReason: string | null;
};

export type WalletTopupRow = {
  id: string;
  status: TopupStatus;
  amount_bob: string;
  base_usdt: string;
  amount_usdt_expected: string;
  fx_rate_to_bob: string;
  note_code: string;
  raw_confirmation: unknown;
  failure_reason: string | null;
  review_reason: string | null;
  expires_at: Date;
  created_at: Date;
  confirmed_at: Date | null;
};

const TOPUP_VIEW_COLUMNS = `id,
  status,
  amount_bob::text AS amount_bob,
  base_usdt::text AS base_usdt,
  amount_usdt_expected::text AS amount_usdt_expected,
  fx_rate_to_bob::text AS fx_rate_to_bob,
  note_code,
  raw_confirmation,
  failure_reason,
  review_reason,
  expires_at,
  created_at,
  confirmed_at`;

function toColumnSafeIp(ip: string | null | undefined): string | null {
  if (!ip) return null;
  return isIP(ip) > 0 ? ip : null;
}

function effectiveStatus(row: WalletTopupRow, now: Date): TopupStatus {
  if (
    (row.status === "created" || row.status === "pending") &&
    row.expires_at.getTime() <= now.getTime()
  ) {
    return "expired";
  }
  return row.status;
}

export function walletTopupViewFromRow(
  row: WalletTopupRow,
  now: Date = new Date(),
): WalletTopupView {
  return {
    status: effectiveStatus(row, now),
    amountBob: normalizeExpectedAmount(row.amount_bob),
    baseUsdt: normalizeExpectedAmount(row.base_usdt),
    amountUsdtExpected: normalizeExpectedAmount(row.amount_usdt_expected),
    fxRateToBob: normalizeExpectedAmount(row.fx_rate_to_bob),
    noteCode: row.note_code,
    expiresAt: row.expires_at.toISOString(),
    createdAt: row.created_at.toISOString(),
    confirmedAt: row.confirmed_at ? row.confirmed_at.toISOString() : null,
    fixedQr: fixedQrViewFromSnapshot(row.raw_confirmation),
    failureReason: row.failure_reason,
    reviewReason: row.review_reason,
  };
}

export type CreateWalletTopupInput = {
  userId: string;
  /** Exactly one of the two amounts is accepted. */
  amountBobRaw?: unknown;
  amountUsdRaw?: unknown;
  ip: string | null;
  correlationId?: string;
  clock?: { now(): Date };
  /** Inyectable en tests; por defecto `crypto.randomInt`. */
  nextInt?: RandomInt;
};

export type WalletTopupDeps = {
  pool: Pick<Pool, "connect" | "query">;
};

export type CreateWalletTopupResult = {
  topup: WalletTopupView;
  /** Token opaco en claro: solo viaja en la URL, nunca se persiste ni loguea. */
  token: string;
  created: boolean;
};

async function insertAudit(
  db: Queryable,
  input: {
    actorType: "user" | "system";
    actorUserId: string | null;
    action: string;
    entityId: string | null;
    before: unknown;
    after: unknown;
    ip: string | null;
    correlationId: string | null;
  },
): Promise<void> {
  await db.query(
    `INSERT INTO audit_log (
       actor_type, actor_user_id, action, entity_type, entity_id,
       before, after, ip, correlation_id
     ) VALUES ($1, $2, $3, 'wallet_topup', $4, $5::jsonb, $6::jsonb, $7::inet, $8)`,
    [
      input.actorType,
      input.actorUserId,
      input.action,
      input.entityId,
      input.before === null ? null : JSON.stringify(input.before),
      JSON.stringify(input.after),
      toColumnSafeIp(input.ip),
      input.correlationId,
    ],
  );
}

async function recordCreationRejection(
  pool: Pick<Pool, "query">,
  input: CreateWalletTopupInput,
  code: string,
): Promise<void> {
  const ip = toColumnSafeIp(input.ip);
  try {
    await insertAudit(pool, {
      actorType: "user",
      actorUserId: input.userId,
      action: "wallet_topup.rejected",
      entityId: null,
      before: null,
      after: { result: "rejected", reason: code },
      ip,
      correlationId: input.correlationId ?? null,
    });
  } catch (err) {
    logEvent("error", "wallet_topup_rejection_audit_failed", {
      userId: input.userId,
      reason: code,
      error: describeError(err),
    });
  }
  logEvent("warn", "wallet_topup_rejected", {
    userId: input.userId,
    reason: code,
    correlationId: input.correlationId,
  });
}

async function createWalletTopupInTx(
  db: PoolClient,
  input: CreateWalletTopupInput,
): Promise<CreateWalletTopupResult> {
  const now = input.clock?.now() ?? new Date();
  const nowIso = now.toISOString();

  const usdMode = input.amountUsdRaw !== undefined;
  let amountBob: string;
  let amountUsd: string | null = null;
  let frozenRate: string | null = null;
  if (usdMode) {
    if (input.amountBobRaw !== undefined || parseTopupAmountBob(input.amountUsdRaw) === null) {
      throw new BusinessError(WALLET_TOPUP_INVALID_AMOUNT);
    }
    const usdRate = await loadLatestUsdToBobRate(db);
    if (usdRate === null) throw new BusinessError(FX_RATE_MISSING);
    const validated = validateTopupAmountUsd(input.amountUsdRaw, usdRate);
    if (!validated.ok) throw new BusinessError(WALLET_TOPUP_INVALID_AMOUNT);
    amountBob = validated.amountBob;
    amountUsd = validated.amountUsd;
    frozenRate = usdRate;
  } else {
    const validated = validateTopupAmountBob(input.amountBobRaw);
    if (!validated.ok) throw new BusinessError(WALLET_TOPUP_INVALID_AMOUNT);
    amountBob = validated.amountBob;
  }

  // Serializa la creación por usuario: una abierta, tope diario y ráfaga.
  const user = await db.query<{ id: string }>(
    `SELECT id FROM users WHERE id = $1 FOR UPDATE`,
    [input.userId],
  );
  if (!user.rows[0]) throw new BusinessError(FORBIDDEN);

  const settings = await loadFraudSettings(db);
  if (settings === null) throw new BusinessError(ACCESS_NOT_ALLOWED);
  if (settings.blockIpEnabled && (await isIpBlocked(db, input.ip))) {
    throw new BusinessError(ACCESS_NOT_ALLOWED);
  }

  const existing = await db.query<WalletTopupRow>(
    `SELECT ${TOPUP_VIEW_COLUMNS}
     FROM wallet_topups
     WHERE user_id = $1 AND status IN ('created', 'pending', 'review')
     ORDER BY created_at DESC, id DESC
     LIMIT 1
     FOR UPDATE`,
    [input.userId],
  );
  const open = existing.rows[0];
  if (open) {
    if (open.status === "review") {
      throw new BusinessError(WALLET_TOPUP_REVIEW_PENDING);
    }
    if (open.expires_at.getTime() > now.getTime()) {
      // Refrescar/volver atrás devuelve la MISMA recarga (monto, código, vencimiento).
      const issued = generateOpaqueToken();
      await db.query(
        `UPDATE wallet_topups SET token_hash = $2 WHERE id = $1`,
        [open.id, issued.hash.toString("hex")],
      );
      logEvent("info", "wallet_topup_refreshed", {
        userId: input.userId,
        topupId: open.id,
        result: "refreshed",
        correlationId: input.correlationId,
      });
      return {
        topup: walletTopupViewFromRow(open, now),
        token: issued.plaintext,
        created: false,
      };
    }
    await db.query(
      `UPDATE wallet_topups
       SET status = 'expired', updated_at = $2::timestamptz
       WHERE id = $1 AND status IN ('created', 'pending')`,
      [open.id, nowIso],
    );
  }

  const used = await db.query<{ used: string }>(
    `SELECT COALESCE(SUM(amount_bob), 0)::text AS used
     FROM wallet_topups
     WHERE user_id = $1
       AND status IN ('created', 'pending', 'confirmed', 'late_confirmed', 'review')
       AND created_at >= $2::timestamptz - interval '24 hours'`,
    [input.userId, nowIso],
  );
  if (wouldExceedDailyTopupLimit(used.rows[0]?.used ?? "0", amountBob)) {
    throw new BusinessError(WALLET_TOPUP_DAILY_LIMIT);
  }

  const rate = frozenRate ?? (await loadLatestUsdToBobRate(db));
  if (rate === null) throw new BusinessError(FX_RATE_MISSING);
  const baseUsdt = amountUsd ?? quoteBaseUsdt(amountBob, rate);
  if (baseUsdt === null) throw new BusinessError(FX_RATE_MISSING);

  const publishedQr = await getCachedPublishedPaymentQr("binance_pay", { db });
  if (!publishedQr) throw new BusinessError(PAYMENT_METHOD_DISABLED);
  const fixedQrSnapshot = {
    mode: "fixed_qr" as const,
    qrVersionId: publishedQr.id,
    version: publishedQr.version,
    publicId: publishedQr.publicId,
    format: publishedQr.format,
    sha256: publishedQr.sha256,
  };

  const allocation = await allocateBinanceSapiTopupCharge(db, {
    baseAmount: baseUsdt,
    nextInt: input.nextInt,
    correlationId: input.correlationId,
  });

  const issued = generateOpaqueToken();
  const tokenHash = issued.hash.toString("hex");
  const expiresAt = new Date(now.getTime() + WALLET_TOPUP_TTL_MS);
  const inserted = await db.query<WalletTopupRow>(
    `INSERT INTO wallet_topups (
       user_id, amount_bob, base_usdt, amount_usdt_expected, fx_rate_to_bob,
       note_code, status, token_hash, raw_confirmation, created_ip,
       expires_at, created_at
     ) VALUES (
       $1, $2::numeric, $3::numeric, $4::numeric, $5::numeric,
       $6, 'created', $7, $8::jsonb, $9::inet,
       $10::timestamptz, $11::timestamptz
     )
     RETURNING ${TOPUP_VIEW_COLUMNS}`,
    [
      input.userId,
      amountBob,
      baseUsdt,
      allocation.amountExpected,
      rate,
      allocation.noteCode,
      tokenHash,
      JSON.stringify(fixedQrSnapshot),
      toColumnSafeIp(input.ip),
      expiresAt.toISOString(),
      nowIso,
    ],
  );
  const row = inserted.rows[0];
  if (!row) throw new BusinessError(PAYMENT_METHOD_DISABLED);

  await insertAudit(db, {
    actorType: "user",
    actorUserId: input.userId,
    action: "wallet_topup.created",
    entityId: row.id,
    before: null,
    after: {
      result: "created",
      status: "created",
      amountBob,
      baseUsdt,
      amountUsdtExpected: allocation.amountExpected,
      noteCode: allocation.noteCode,
      fxRateToBob: normalizeExpectedAmount(rate),
      expiresAt: expiresAt.toISOString(),
    },
    ip: input.ip,
    correlationId: input.correlationId ?? null,
  });

  logEvent("info", "wallet_topup_created", {
    userId: input.userId,
    topupId: row.id,
    amountBob,
    amountUsdt: allocation.amountExpected,
    result: "created",
    correlationId: input.correlationId,
  });

  return {
    topup: walletTopupViewFromRow(row, now),
    token: issued.plaintext,
    created: true,
  };
}

/**
 * Crea (o refresca) la recarga abierta del usuario en una TX atómica.
 * Los rechazos de negocio se auditan fuera de la TX para que persistan.
 */
export async function createWalletTopup(
  deps: WalletTopupDeps,
  input: CreateWalletTopupInput,
): Promise<CreateWalletTopupResult> {
  const client = await deps.pool.connect();
  let result: CreateWalletTopupResult | null = null;
  try {
    await client.query("BEGIN");
    result = await createWalletTopupInTx(client, input);
    await client.query("COMMIT");
  } catch (err) {
    try {
      await client.query("ROLLBACK");
    } catch {
      /* el error original manda */
    }
    if (err instanceof BusinessError) {
      await recordCreationRejection(deps.pool, input, err.code);
    } else if (err instanceof Error) {
      logEvent("error", "wallet_topup_create_failed", {
        userId: input.userId,
        error: describeError(err),
        correlationId: input.correlationId,
      });
    }
    throw err;
  } finally {
    client.release();
  }
  if (!result) throw new BusinessError(PAYMENT_METHOD_DISABLED);
  return result;
}

function resolveTokenHash(token: string): string {
  return hashOpaqueToken(token).toString("hex");
}

/** Lectura por token (única autorización del cliente). Falla uniforme si no existe. */
export async function readWalletTopupByToken(
  db: Queryable,
  token: string,
  opts?: { clock?: { now(): Date } },
): Promise<WalletTopupView> {
  if (typeof token !== "string" || token.length === 0 || token.length > 256) {
    throw new BusinessError(WALLET_TOPUP_NOT_FOUND);
  }
  const result = await db.query<WalletTopupRow>(
    `SELECT ${TOPUP_VIEW_COLUMNS}
     FROM wallet_topups
     WHERE token_hash = $1
     LIMIT 1`,
    [resolveTokenHash(token)],
  );
  const row = result.rows[0];
  if (!row) throw new BusinessError(WALLET_TOPUP_NOT_FOUND);
  return walletTopupViewFromRow(row, opts?.clock?.now() ?? new Date());
}

/** Recarga abierta vigente (o en revisión) del usuario para la tarjeta de billetera. */
export async function getOpenWalletTopupForUser(
  db: Queryable,
  userId: string,
  opts?: { clock?: { now(): Date } },
): Promise<WalletTopupView | null> {
  const now = opts?.clock?.now() ?? new Date();
  const result = await db.query<WalletTopupRow>(
    `SELECT ${TOPUP_VIEW_COLUMNS}
     FROM wallet_topups
     WHERE user_id = $1 AND status IN ('created', 'pending', 'review')
     ORDER BY created_at DESC, id DESC
     LIMIT 1`,
    [userId],
  );
  const row = result.rows[0];
  if (!row) return null;
  const view = walletTopupViewFromRow(row, now);
  if (view.status === "expired") return null;
  return view;
}
