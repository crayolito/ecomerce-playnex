"use server";

import { adminDeps } from "../../admin/data/admin-runtime";
import { registerProvider } from "../application/admin-providers";

/**
 * ALTA (registro) de un proveedor desde `/admin/proveedores` (C2, AC-V32):
 * crea la fila `provider_accounts` que habilita la pantalla, el sync y el tick
 * para ese `provider`. Nace fail-closed (`enabled=false`, saldo desconocido).
 */
export async function registerProviderAction(raw: unknown) {
  return registerProvider(adminDeps(), raw);
}
