import type { AdminRole } from "../../../../data/admin.types";

/** Acceso al panel: solo role === "admin". */
export function canAccessAdmin(role: AdminRole): boolean {
  return role === "admin";
}
