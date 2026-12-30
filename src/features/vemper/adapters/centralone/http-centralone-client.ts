import "server-only";

import type { ProviderRequestRecord } from "../../data/provider-requests";
import type { ProviderCall } from "../../domain/error-classification";
import {
  readCentralOneConfig,
  type CentralOneConfig,
} from "../../domain/provider-config";
import type { CentralOneClient } from "../../ports/centralone-client";
import type { ProviderCatalogQuery, ProviderCreateOrderInput } from "../../ports/provider-types";
import { providerFailure, sendProviderHttpCall } from "../http-core";

export const CENTRALONE_PROVIDER = "centralone";

export type CentralOneClientOptions = {
  config?: CentralOneConfig | null;
  fetchImpl?: (input: string, init: RequestInit) => Promise<Response>;
  onAttempt?: (record: ProviderRequestRecord) => void | Promise<void>;
  context?: { correlationId?: string | null; providerOrderId?: string | null };
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  random?: () => number;
};

export function createCentralOneClient(
  options: CentralOneClientOptions = {},
): CentralOneClient {
  const config = options.config === undefined ? readCentralOneConfig() : options.config;
  const deps = {
    fetchImpl: options.fetchImpl,
    onAttempt: options.onAttempt,
    context: options.context,
    sleep: options.sleep,
    now: options.now,
    random: options.random,
  };

  function call<T>(
    method: "GET" | "POST",
    path: string,
    extra?: { query?: URLSearchParams; body?: unknown; idempotencyKey?: string },
  ): Promise<ProviderCall<T>> {
    if (!config) return Promise.resolve(providerFailure("config") as ProviderCall<T>);
    const query = extra?.query?.toString();
    const url = `${config.baseUrl}${path}${query ? `?${query}` : ""}`;
    return sendProviderHttpCall<T>({
      provider: CENTRALONE_PROVIDER,
      method,
      url,
      timeoutMs: config.timeoutMs,
      body: extra?.body,
      deps,
      headers: () => {
        const headers: Record<string, string> = {
          Authorization: `Bearer ${config.apiKey}`,
        };
        if (extra?.idempotencyKey) headers["Idempotency-Key"] = extra.idempotencyKey;
        return headers;
      },
    });
  }

  return {
    getBalance: () => call("GET", "/balance"),
    listCatalog: (query?: ProviderCatalogQuery) => {
      const params = new URLSearchParams();
      const limit = query?.limit ?? 1000;
      if (limit > 0) params.set("limit", String(limit));
      if (query?.cursor) params.set("cursor", query.cursor);
      return call("GET", "/catalog", {
        query: params.toString() ? params : undefined,
      });
    },
    createOrder: (input: ProviderCreateOrderInput) => {
      const body: Record<string, unknown> = {
        items: input.items.map((item) => {
          const out: Record<string, unknown> = {
            catalog_item_id: item.catalogItemId,
            quantity: item.quantity,
          };
          if (item.targetPayload && Object.keys(item.targetPayload).length > 0) {
            out.target_payload = item.targetPayload;
          }
          if (item.expectedUnitPrice !== undefined) {
            const price = Number(item.expectedUnitPrice);
            out.expected_unit_price = Number.isFinite(price) ? price : item.expectedUnitPrice;
          }
          return out;
        }),
      };
      if (input.note) body.note = input.note.slice(0, 500);
      return call("POST", "/orders", {
        body,
        idempotencyKey: input.idempotencyKey,
      });
    },
    getOrder: (externalOrderId: string) =>
      call("GET", `/orders/${encodeURIComponent(externalOrderId)}`),
    getOrderCodes: (externalOrderId: string) =>
      call("GET", `/orders/${encodeURIComponent(externalOrderId)}/codes`),
  };
}
