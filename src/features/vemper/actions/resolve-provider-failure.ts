"use server";

import { adminDeps } from "../../admin/data/admin-runtime";
import { resolveProviderFailureByChat } from "../application/admin-failures";

/**
 * Acción admin de la cola de fallos (U7.3): "resolver por chat" sobre un
 * encargo `failed` / `requires_action`. Sin reintento manual (AC-V27); authz,
 * rate limit, validación y TX { conversación + marca + audit } las aporta
 * `runAdminMutation`.
 */
export async function resolveProviderFailureAction(raw: unknown) {
  return resolveProviderFailureByChat(adminDeps(), raw);
}
