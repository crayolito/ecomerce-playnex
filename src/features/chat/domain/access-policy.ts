import { canAccessConversation } from "../../entrega/domain/access-policy";
import type { ChatViewer } from "./types";

export { canAccessConversation, canRevealOrderContent } from "../../entrega/domain/access-policy";

export type ConversationResource = {
  userId: string | null;
  accessTokenHash: Buffer | null;
};

export function canAccessAs(viewer: ChatViewer, resource: ConversationResource): boolean {
  if (viewer.kind === "none") return false;
  if (viewer.kind === "user") {
    if (viewer.role === "admin") return true;
    return resource.userId !== null && resource.userId === viewer.userId;
  }
  if (!viewer.token || !resource.accessTokenHash) return false;
  return canAccessConversation(resource, viewer);
}
