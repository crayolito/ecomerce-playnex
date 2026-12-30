import type {
  ProviderCatalogClient,
  ProviderCatalogQuery,
  ProviderCreateOrderInput,
  ProviderWorkMethods,
} from "./provider-types";
import type { ProviderCall } from "../domain/error-classification";

export interface CentralOneClient extends ProviderWorkMethods, ProviderCatalogClient {
  getBalance(): Promise<ProviderCall<unknown>>;
  listCatalog(query?: ProviderCatalogQuery): Promise<ProviderCall<unknown>>;
  createOrder(input: ProviderCreateOrderInput): Promise<ProviderCall<unknown>>;
  getOrder(externalOrderId: string): Promise<ProviderCall<unknown>>;
  getOrderCodes(externalOrderId: string): Promise<ProviderCall<unknown>>;
}
