import "server-only";
import type { PoolClient } from "pg";
import { z } from "zod";
import {
  CONFIG_MISSING,
  INPUT_DATA_INVALID,
  START_PAYMENT_FAILED,
  VALIDATION_FAILED,
  VARIANT_UNAVAILABLE,
} from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import type { PriceRegion } from "../../../lib/currency/region-pricing";
import type { SessionDTO } from "../../../lib/session/types";
import { generateOpaqueToken } from "../../../lib/tokens/opaque-token";
import {
  loadLatestUsdToBobRate,
  type Queryable,
  type StoreCurrency,
} from "../../product-detail/lib/price-fx";
import { resolveUnitPrice } from "../../product-detail/lib/price-resolver";
import { isInternalPoolProductType } from "../../../lib/catalog/buyer-variant";
import {
  addLineToSubtotal,
  costSnapshot,
  totalFromSubtotalCents,
} from "./create-order-money";
import {
  audienceFor,
  buyerTypeOf,
  isStoreCurrency,
} from "./create-order-party";
import { freezeFxRateToBob } from "./fx-freeze";
import {
  assertSameIdempotencyRequest,
  CREATE_ORDER_IDEMPOTENCY_SCOPE,
  hashIdempotencyRequest,
  lookupIdempotencyKey,
  saveIdempotencyKey,
} from "./idempotency";
import { assertPaymentMethodAllowed } from "./method-matrix";
import { assertOrderCurrencyRailEnabled } from "./order-currency-rail";
import { assertCheckoutAllowed } from "../../antifraud/application/assert-checkout-allowed";
import { recordCheckoutDeviceContext } from "../../antifraud/data/checkout-device-context";
import type {
  CaptchaPort,
  CatalogPricePort,
  StartPaymentPort,
} from "./ports";
import { enqueueOrderExpireJob } from "./order-expire-job";
import { planOwnStockReservations } from "./stock-reserve-plan";
import { decrementManualStock, reserveOwnStock } from "./stock";
import {
  shouldValidateInputFormat,
  validateCheckoutInputData,
} from "./validate-input-data";

/** S3: todo pedido nuevo se cobra en USD; la moneda de entrada es solo vista. */
const ORDER_CURRENCY: StoreCurrency = "USD";

export type CreateOrderLineInput = {
  variantId: string;
  quantity: number;
  inputData?: Record<string, unknown>;
};

export type CreateOrderInput = {
  lines: CreateOrderLineInput[];
  currency: string;
  methodCode: string;
  guestEmail?: string | null;
  captchaToken?: string | null;
  idempotencyKey: string;
  session: SessionDTO | null;
  /** Server-derived price region; never taken from the body. */
  region?: PriceRegion;
  correlationId: string;
  clientIp?: string | null;
  /** Header `X-Device-Fingerprint` crudo; el puerto B lo normaliza y hashea. */
  deviceFingerprintHeader?: string | null;
  /** Precios/totales del cliente — se ignoran (AC-C). */
  clientQuotedTotal?: unknown;
  clientQuotedPrices?: unknown;
};

export type CreateOrderResult = {
  orderId: string;
  publicCode: string;
  accessToken: string;
  currency: StoreCurrency;
  total: string;
  priceAudience: "client" | "reseller";
  fxRateToBob: string;
  expiresAt: string;
  status: "pending_payment";
  startPayment: { ok: true; providerRef: string | null } | { ok: false; code: string };
};

export type CreateOrderDeps = {
  pool: Queryable & { connect(): Promise<PoolClient> };
  prices?: CatalogPricePort;
  startPayment: StartPaymentPort;
  captcha?: CaptchaPort;
  /** AC-MR-22: lectura del riel (`payment_methods`) de la moneda. Sin ella no hay create. */
  currencyRail: {
    load(db: Queryable): Promise<{ BOB: boolean; USD: boolean }>;
  };
  clock?: { now(): Date };
};

type VariantSnap = {
  id: string;
  product_title: string;
  variant_name: string;
  fulfillment_type: string;
  manual_fulfillment_type: string | null;
  input_schema: unknown;
  stock_quantity: number | null;
  cost_amount: string | null;
  cost_currency: StoreCurrency | null;
};

type LineBuilt = {
  variantId: string;
  quantity: number;
  inputData: Record<string, unknown>;
  listPrice: string;
  unitPrice: string;
  lineTotal: string;
  fulfillmentType: string;
  stockQuantity: number | null;
  productTitle: string;
  variantName: string;
  priceMode: "manual" | "derived";
  costAmount: string | null;
  costCurrency: StoreCurrency | null;
  costFxRate: string | null;
  costBob: string | null;
};

/**
 * Settings que afectan el pedido (AC-PRECIOS-4/5/6). Sin fila no hay pedido: no se inventa TTL.
 */
async function loadCheckoutSettings(
  db: Queryable,
): Promise<{ reservationTtlMinutes: number }> {
  const result = await db.query<{ reservation_ttl_minutes: number }>(
    `SELECT reservation_ttl_minutes FROM store_settings WHERE id = true`,
  );
  const row = result.rows[0];
  if (!row) throw new BusinessError(CONFIG_MISSING);
  return { reservationTtlMinutes: row.reservation_ttl_minutes };
}

async function loadVariantSnap(
  db: PoolClient,
  variantId: string,
): Promise<VariantSnap> {
  const result = await db.query<VariantSnap>(
    `SELECT v.id,
            p.title AS product_title,
            v.name AS variant_name,
            v.fulfillment_type,
            p.manual_fulfillment_type,
            p.input_schema,
            v.stock_quantity,
            v.cost_amount::text AS cost_amount,
            v.cost_currency AS cost_currency
     FROM product_variants v
     JOIN products p ON p.id = v.product_id
     WHERE v.id = $1
       AND v.deleted_at IS NULL
       AND v.is_enabled
       AND p.deleted_at IS NULL
       AND p.status = 'active'`,
    [variantId],
  );
  const row = result.rows[0];
  if (!row) throw new BusinessError(VARIANT_UNAVAILABLE);
  // own_stock: la disponibilidad real se decide en SKIP LOCKED (INSUFFICIENT_STOCK),
  // no en la vista — evita TOCTOU que convierta la carrera en VARIANT_UNAVAILABLE.
  // manual_chat con stock_quantity tiene la misma carrera: la decide el UPDATE atómico.
  if (row.fulfillment_type !== "own_stock" && row.fulfillment_type !== "manual_chat") {
    const avail = await db.query<{ ok: boolean }>(
      `SELECT COALESCE(is_available, false) AS ok
       FROM v_variant_availability WHERE variant_id = $1`,
      [variantId],
    );
    if (!avail.rows[0]?.ok) throw new BusinessError(VARIANT_UNAVAILABLE);
  }
  return row;
}

type HiddenLineResolution = { variantId: string; hidden: boolean };

/**
 * Hidden Accounts/Codes lines ignore a manipulated `variantId` and resolve the first enabled
 * available variant by admin position. Locking the product row serializes concurrent buyers of
 * the same product: after the first commits, the next re-reads availability and either takes the
 * remaining units of the same variant or moves to the next one, never overselling.
 */
async function resolveHiddenLineVariant(
  db: PoolClient,
  requestedVariantId: string,
): Promise<HiddenLineResolution> {
  const ref = await db.query<{
    product_id: string;
    manual_fulfillment_type: string | null;
    fulfillment_type: string;
  }>(
    `SELECT p.id AS product_id, p.manual_fulfillment_type, v.fulfillment_type
       FROM product_variants v
       JOIN products p ON p.id = v.product_id
      WHERE v.id = $1`,
    [requestedVariantId],
  );
  const row = ref.rows[0];
  if (!row) throw new BusinessError(VARIANT_UNAVAILABLE);
  const hidden =
    isInternalPoolProductType(row.manual_fulfillment_type) &&
    (row.fulfillment_type === "manual_chat" || row.fulfillment_type === "own_stock");
  if (!hidden) return { variantId: requestedVariantId, hidden: false };

  const product = await db.query<{ id: string }>(
    `SELECT id
       FROM products
      WHERE id = $1
        AND deleted_at IS NULL
        AND status = 'active'
      FOR UPDATE`,
    [row.product_id],
  );
  if (!product.rows[0]) throw new BusinessError(VARIANT_UNAVAILABLE);

  const resolved = await db.query<{ id: string }>(
    `SELECT v.id
       FROM product_variants v
      WHERE v.product_id = $1
        AND v.deleted_at IS NULL
        AND v.is_enabled
        AND (
          (v.fulfillment_type = 'own_stock' AND EXISTS (
             SELECT 1 FROM stock_units su
              WHERE su.variant_id = v.id AND su.status = 'available'
          ))
          OR (v.fulfillment_type = 'manual_chat' AND (v.stock_quantity IS NULL OR v.stock_quantity > 0))
        )
      ORDER BY v.position, v.created_at, v.id
      LIMIT 1
      FOR UPDATE`,
    [row.product_id],
  );
  const selected = resolved.rows[0];
  if (!selected) throw new BusinessError(VARIANT_UNAVAILABLE);
  return { variantId: selected.id, hidden: true };
}

/**
 * Crea pedido + freeze + reserva stock. Turnstile/FX pre-TX. StartPayment post-commit fail-closed.
 */
export async function createOrder(
  input: CreateOrderInput,
  deps: CreateOrderDeps,
): Promise<CreateOrderResult> {
  if (!input.idempotencyKey || input.idempotencyKey.length > 128) {
    throw new BusinessError(VALIDATION_FAILED);
  }
  if (!Array.isArray(input.lines) || input.lines.length === 0) {
    throw new BusinessError(VALIDATION_FAILED);
  }
  if (!isStoreCurrency(input.currency)) {
    throw new BusinessError(VALIDATION_FAILED);
  }

  const isGuest = input.session === null;
  const buyerType = buyerTypeOf(input.session);
  if (isGuest) {
    const email = (input.guestEmail ?? "").trim().toLowerCase();
    if (!email || !email.includes("@")) {
      throw new BusinessError(INPUT_DATA_INVALID);
    }
    if (deps.captcha) {
      await deps.captcha.verify({
        token: input.captchaToken,
        remoteIp: input.clientIp ?? null,
      });
    }
  }

  // Puerto B (fail-closed): listas/multi-cuenta antes de tocar dinero. Guest exige
  // fingerprint con el toggle encendido; cuenta lo registra si viene.
  const edge = await assertCheckoutAllowed(deps.pool, {
    buyerType,
    email: isGuest ? (input.guestEmail ?? "").trim().toLowerCase() : null,
    userId: input.session?.userId ?? null,
    ip: input.clientIp ?? null,
    fingerprintHeader: input.deviceFingerprintHeader ?? null,
  });

  assertPaymentMethodAllowed({
    currency: ORDER_CURRENCY,
    methodCode: input.methodCode,
    isGuest,
  });

  const priceRegion: PriceRegion = input.region ?? "foreign";
  const requestHash = hashIdempotencyRequest({
    priceRegion,
    lines: input.lines,
    currency: ORDER_CURRENCY,
    methodCode: input.methodCode,
    guestEmail: isGuest ? (input.guestEmail ?? "").trim().toLowerCase() : null,
    userId: input.session?.userId ?? null,
  });

  // Idempotencia + FX fuera de la TX de dinero (lookup); FX fail-closed sin escrituras.
  const prior = await lookupIdempotencyKey({
    db: deps.pool,
    scope: CREATE_ORDER_IDEMPOTENCY_SCOPE,
    key: input.idempotencyKey,
  });
  if (prior) {
    assertSameIdempotencyRequest(prior.requestHash, requestHash);
    return prior.response as CreateOrderResult;
  }

  // AC-MR-22 (fail-closed): la moneda sin NINGÚN riel habilitado no crea pedido.
  // Antes del freeze FX (AC-MR-11: sin tasa + riel encendido sigue 503) y de la TX.
  assertOrderCurrencyRailEnabled({
    currency: ORDER_CURRENCY,
    rail: await deps.currencyRail.load(deps.pool),
  });

  const fxRate = freezeFxRateToBob(await loadLatestUsdToBobRate(deps.pool));

  // AC-PRECIOS-4/6: el TTL sale de `store_settings`; no hay valores hardcodeados.
  const checkoutSettings = await loadCheckoutSettings(deps.pool);

  const clock = deps.clock ?? { now: () => new Date() };
  const now = clock.now();
  const expiresAt = new Date(now.getTime() + checkoutSettings.reservationTtlMinutes * 60_000);
  const priceAudience = audienceFor(input.session);
  const prices: CatalogPricePort = deps.prices ?? {
    resolve: ({ variantId, session, currency, db }) =>
      resolveUnitPrice({
        variantId,
        session,
        currency,
        region: priceRegion,
        pool: db as never,
      }),
  };

  const client = await deps.pool.connect();
  let committed: {
    orderId: string;
    publicCode: string;
    accessToken: string;
    total: string;
    resultBase: Omit<CreateOrderResult, "startPayment">;
  } | null = null;

  try {
    await client.query("BEGIN");

    // Reintentos concurrentes con el mismo key se serializan (AC-SF-08): el primer
    // create que toma el lock escribe la fila; los demás releen y devuelven la misma orden.
    await client.query(
      `SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`,
      [`${CREATE_ORDER_IDEMPOTENCY_SCOPE}:${input.idempotencyKey}`],
    );
    const inTxPrior = await lookupIdempotencyKey({
      db: client,
      scope: CREATE_ORDER_IDEMPOTENCY_SCOPE,
      key: input.idempotencyKey,
    });
    if (inTxPrior) {
      assertSameIdempotencyRequest(inTxPrior.requestHash, requestHash);
      await client.query("COMMIT");
      return inTxPrior.response as CreateOrderResult;
    }

    const lines: LineBuilt[] = [];
    let subtotalCents = 0;

    for (const line of input.lines) {
      if (!Number.isSafeInteger(line.quantity) || line.quantity < 1) {
        throw new BusinessError(VALIDATION_FAILED);
      }
      const hiddenLine = await resolveHiddenLineVariant(client, line.variantId);
      const variantId = hiddenLine.variantId;
      const snap = await loadVariantSnap(client, variantId);
      // Internal Accounts/Codes immediate variants are one stock unit: one unit per line.
      if (
        hiddenLine.hidden &&
        snap.fulfillment_type === "own_stock" &&
        line.quantity !== 1
      ) {
        throw new BusinessError(VALIDATION_FAILED);
      }
      const inputData = validateCheckoutInputData(
        line.inputData ?? {},
        snap.input_schema,
        {
          allowNumber: snap.manual_fulfillment_type === "manual_topup",
          validateFormat: shouldValidateInputFormat({
            fulfillmentType: snap.fulfillment_type,
            manualFulfillmentType: snap.manual_fulfillment_type,
          }),
        },
      );
      const price = await prices.resolve({
        variantId,
        session: input.session,
        currency: ORDER_CURRENCY,
        region: priceRegion,
        db: client,
      });
      if (price.currency !== ORDER_CURRENCY) {
        throw new BusinessError(VALIDATION_FAILED);
      }
      const unitAmount = price.amount;
      const rolled = addLineToSubtotal(subtotalCents, unitAmount, line.quantity);
      subtotalCents = rolled.nextSubtotalCents;
      const costs = costSnapshot({
        priceMode: price.priceMode,
        costAmount: snap.cost_amount,
        costCurrency: snap.cost_currency,
        fxRateToBob: fxRate,
        orderCurrency: ORDER_CURRENCY,
      });
      lines.push({
        variantId,
        quantity: line.quantity,
        inputData,
        listPrice: price.amount,
        unitPrice: unitAmount,
        lineTotal: rolled.lineTotal,
        fulfillmentType: snap.fulfillment_type,
        stockQuantity: snap.stock_quantity,
        productTitle: snap.product_title,
        variantName: snap.variant_name,
        priceMode: price.priceMode,
        ...costs,
      });
    }

    const total = totalFromSubtotalCents(subtotalCents);
    const { plaintext, hash } = generateOpaqueToken();

    const orderIns = await client.query<{
      id: string;
      public_code: string;
    }>(
      `INSERT INTO orders (
         user_id, guest_email, buyer_type, access_token_hash, status,
         currency, subtotal, discount_total, total, expires_at, created_ip,
         price_audience, fx_rate_to_bob, price_region
       ) VALUES (
         $1, $2, $3, $4, 'pending_payment',
         $5, $6::numeric, 0, $6::numeric, $7, $8::inet,
         $9, $10::numeric, $11
       )
       RETURNING id, public_code`,
      [
        isGuest ? null : input.session!.userId,
        isGuest ? (input.guestEmail ?? "").trim().toLowerCase() : null,
        buyerType,
        hash,
        ORDER_CURRENCY,
        total,
        expiresAt.toISOString(),
        input.clientIp ?? null,
        priceAudience,
        fxRate,
        priceRegion,
      ],
    );
    const order = orderIns.rows[0];

    // Contexto de dispositivo (capa B): atómico con el pedido; se purga post-decisión.
    if (edge.fingerprintHash) {
      await recordCheckoutDeviceContext(client, {
        orderId: order.id,
        fingerprintHash: edge.fingerprintHash,
      });
    }

    const orderItemIds: string[] = [];
    for (const line of lines) {
      const itemIns = await client.query<{ id: string }>(
        `INSERT INTO order_items (
           order_id, variant_id, product_title, variant_name, fulfillment_type,
           quantity, list_price, promo_discount_pct, reseller_discount_pct,
           unit_price, line_total, cost_amount, cost_currency, cost_fx_rate, cost_bob,
           input_data, fulfillment_status
         ) VALUES (
           $1, $2, $3, $4, $5,
           $6, $7::numeric, 0, $8::numeric,
           $9::numeric, $10::numeric, $11::numeric, $12, $13::numeric, $14::numeric,
           $15::jsonb, 'reserved'
         ) RETURNING id`,
        [
          order.id,
          line.variantId,
          line.productTitle,
          line.variantName,
          line.fulfillmentType,
          line.quantity,
          line.listPrice,
          "0",
          line.unitPrice,
          line.lineTotal,
          line.costAmount,
          line.costCurrency,
          line.costFxRate,
          line.costBob,
          JSON.stringify(line.inputData),
        ],
      );
      orderItemIds.push(itemIns.rows[0].id);
    }

    await decrementManualStock({ db: client, lines });

    const reservePlan = planOwnStockReservations(lines);
    const ownStockIndexes = lines
      .map((line, index) =>
        line.fulfillmentType === "own_stock" ? index : -1,
      )
      .filter((index) => index >= 0);
    for (let p = 0; p < reservePlan.length; p++) {
      const lineIndex = ownStockIndexes[p];
      const item = reservePlan[p];
      await reserveOwnStock({
        db: client,
        variantId: item.variantId,
        orderItemId: orderItemIds[lineIndex],
        quantity: item.quantity,
        reservedUntil: expiresAt,
      });
    }

    await enqueueOrderExpireJob(client, { orderId: order.id, expiresAt });

    const resultBase: Omit<CreateOrderResult, "startPayment"> = {
      orderId: order.id,
      publicCode: order.public_code,
      accessToken: plaintext,
      currency: ORDER_CURRENCY,
      total,
      priceAudience,
      fxRateToBob: fxRate,
      expiresAt: expiresAt.toISOString(),
      status: "pending_payment",
    };

    await saveIdempotencyKey({
      db: client,
      scope: CREATE_ORDER_IDEMPOTENCY_SCOPE,
      key: input.idempotencyKey,
      requestHash,
      response: { ...resultBase, startPayment: { ok: true, providerRef: null } },
      now,
    });

    await client.query("COMMIT");
    committed = {
      orderId: order.id,
      publicCode: order.public_code,
      accessToken: plaintext,
      total,
      resultBase,
    };
  } catch (err) {
    try {
      await client.query("ROLLBACK");
    } catch {
      /* original manda */
    }
    throw err;
  } finally {
    client.release();
  }

  if (!committed) throw new Error("createOrder: commit sin resultado");

  // StartPayment post-commit: fallo tipado no borra el pedido (fail-closed, sin fingir paid).
  let startPayment: CreateOrderResult["startPayment"];
  try {
    const sp = await deps.startPayment.start({
      orderId: committed.orderId,
      publicCode: committed.publicCode,
      amount: committed.total,
      currency: ORDER_CURRENCY,
      buyerType,
      userId: isGuest ? null : input.session!.userId,
      priceAudience,
      fxRateToBob: fxRate,
      expiresAt: expiresAt.toISOString(),
      methodCode: input.methodCode as never,
      correlationId: input.correlationId,
    });
    if (sp.ok) {
      startPayment = { ok: true, providerRef: sp.providerRef };
    } else {
      startPayment = { ok: false, code: sp.code || START_PAYMENT_FAILED };
    }
  } catch {
    startPayment = { ok: false, code: START_PAYMENT_FAILED };
  }

  const finalResult: CreateOrderResult = { ...committed.resultBase, startPayment };

  // Actualiza respuesta idempotente con el outcome real de StartPayment (best-effort).
  try {
    await deps.pool.query(
      `UPDATE idempotency_keys
       SET response = $3::jsonb
       WHERE scope = $1 AND key = $2`,
      [
        CREATE_ORDER_IDEMPOTENCY_SCOPE,
        input.idempotencyKey,
        JSON.stringify(finalResult),
      ],
    );
  } catch {
    /* no tapa el resultado del create */
  }

  return finalResult;
}
