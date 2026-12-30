/** Índice público de entrega: lo único que otras features pueden consumir. */
export type { Queryable } from "./data/db";
export { rowsAffected } from "./data/db";
export { completeProviderDelivery } from "./application/complete-provider-delivery";
export { failProviderDelivery } from "./application/fail-provider-delivery";
