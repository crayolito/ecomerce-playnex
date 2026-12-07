import "server-only";
import { randomUUID } from "node:crypto";
import type { BinancePayConfig } from "./binance-config";
import { binancePaySign } from "./binance-hmac";

export type BinanceCreateOrderInput = {
  merchantTradeNo: string;
  fiatAmount: string;
  currency: "USD";
  description: string;
};

export type BinanceCreateOrderResult = {
  prepayId: string;
  checkoutUrl: string | null;
  raw: unknown;
};

export type BinanceQueryOrderResult = {
  status: string;
  fiatCurrency: string | null;
  fiatAmount: string | null;
  /** Campo fee/settlement del proveedor — NO usar para comparar vs total USD (P5 NO VERIFICADO). */
  totalFee: string | null;
  raw: unknown;
};

type FetchLike = (
  url: string,
  init: RequestInit,
) => Promise<{ ok: boolean; status: number; text(): Promise<string> }>;

export function createBinancePayClient(
  config: BinancePayConfig,
  fetchImpl: FetchLike = fetch,
) {
  async function signedPost(path: string, bodyObj: Record<string, unknown>) {
    const body = JSON.stringify(bodyObj);
    const timestamp = String(Date.now());
    const nonce = randomUUID().replace(/-/g, "");
    const signature = binancePaySign({
      timestamp,
      nonce,
      body,
      apiSecret: config.apiSecret,
    });
    const res = await fetchImpl(`${config.baseUrl}${path}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "BinancePay-Timestamp": timestamp,
        "BinancePay-Nonce": nonce,
        "BinancePay-Certificate-SN": config.apiKey,
        "BinancePay-Signature": signature,
      },
      body,
      signal: AbortSignal.timeout(15_000),
    });
    const text = await res.text();
    let json: unknown = null;
    try {
      json = JSON.parse(text) as unknown;
    } catch {
      json = { rawText: text };
    }
    return { httpOk: res.ok, httpStatus: res.status, json };
  }

  return {
    async createOrder(
      input: BinanceCreateOrderInput,
    ): Promise<BinanceCreateOrderResult> {
      const { httpOk, json } = await signedPost(
        "/binancepay/openapi/v3/order",
        {
          env: { terminalType: "WEB" },
          merchantTradeNo: input.merchantTradeNo,
          orderAmount: Number(input.fiatAmount),
          currency: input.currency,
          description: input.description,
          goodsDetails: [
            {
              goodsType: "02",
              goodsCategory: "Z000",
              referenceGoodsId: input.merchantTradeNo,
              goodsName: input.description.slice(0, 120),
            },
          ],
        },
      );
      const data =
        json && typeof json === "object" && "data" in json
          ? (json as { data: Record<string, unknown> }).data
          : null;
      const prepayId =
        data && typeof data.prepayId === "string" ? data.prepayId : null;
      if (!httpOk || !prepayId) {
        throw new Error("BINANCE_CREATE_FAILED");
      }
      const checkoutUrl =
        data && typeof data.checkoutUrl === "string" ? data.checkoutUrl : null;
      return { prepayId, checkoutUrl, raw: json };
    },

    async queryOrder(prepayId: string): Promise<BinanceQueryOrderResult> {
      const { json } = await signedPost("/binancepay/openapi/v2/order/query", {
        prepayId,
      });
      const data =
        json && typeof json === "object" && "data" in json
          ? (json as { data: Record<string, unknown> }).data
          : null;
      const status =
        data && typeof data.status === "string" ? data.status : "UNKNOWN";
      const fiatCurrency =
        data && typeof data.currency === "string" ? data.currency : null;
      const fiatAmount =
        data && (typeof data.orderAmount === "number" || typeof data.orderAmount === "string")
          ? String(data.orderAmount)
          : null;
      const totalFee =
        data && (typeof data.totalFee === "number" || typeof data.totalFee === "string")
          ? String(data.totalFee)
          : null;
      return { status, fiatCurrency, fiatAmount, totalFee, raw: json };
    },
  };
}

/**
 * Confirmación: estado PAID + moneda/monto fiat del pedido USD.
 * NUNCA compara totalFee (posible USDT/settlement) contra amount_expected USD.
 * Settlement currency: P5 NO VERIFICADO — no se fija moneda de liquidación.
 */
export function binanceQueryMatchesUsdExpectation(input: {
  query: BinanceQueryOrderResult;
  expectedUsdAmount: string;
}): boolean {
  if (input.query.status !== "PAID") return false;
  if (input.query.fiatCurrency !== "USD") return false;
  if (input.query.fiatAmount === null) return false;
  const toCents = (s: string): number | null => {
    const m = /^(\d+)(?:\.(\d{0,2}))?$/.exec(s.trim());
    if (!m) return null;
    const whole = Number(m[1]);
    const frac = Number((m[2] ?? "").padEnd(2, "0").slice(0, 2));
    if (!Number.isSafeInteger(whole) || !Number.isSafeInteger(frac)) return null;
    return whole * 100 + frac;
  };
  const ca = toCents(input.query.fiatAmount);
  const cb = toCents(input.expectedUsdAmount);
  if (ca === null || cb === null) return false;
  return ca === cb;
}
