import { verifyOpaqueToken } from "../../../lib/tokens/opaque-token";

/**
 * Política de acceso pura (design §5.4).
 * - Dueño autenticado o token opaco del pedido: revela contenido.
 * - Admin: administra metadata pero NO revela contenido entregado.
 * - `public_code` nunca autoriza.
 */

export type SessionViewer =
  | { kind: "user"; userId: string; role: "customer" | "reseller" | "admin" }
  | { kind: "guest"; token: string | null }
  | { kind: "none" };

export type OwnedResource = {
  userId: string | null;
  accessTokenHash: Buffer | null;
};

export function canRevealOrderContent(
  resource: OwnedResource,
  viewer: SessionViewer,
): boolean {
  if (viewer.kind === "user") {
    if (viewer.role === "admin") return false;
    return resource.userId !== null && resource.userId === viewer.userId;
  }
  if (viewer.kind === "guest") {
    if (!viewer.token || !resource.accessTokenHash) return false;
    return verifyOpaqueToken(viewer.token, resource.accessTokenHash);
  }
  return false;
}

/** Igual que el pedido, pero el admin SÍ puede administrar la solicitud. */
export function canAccessConversation(
  resource: OwnedResource,
  viewer: SessionViewer,
): boolean {
  if (viewer.kind === "user" && viewer.role === "admin") return true;
  return canRevealOrderContent(resource, viewer);
}
