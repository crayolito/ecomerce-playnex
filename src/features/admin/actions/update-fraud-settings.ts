"use server";

import { adminDeps } from "../data/admin-runtime";
import { fraudSettingsAdapter } from "../infra/fraud-settings-adapter";
import { updateFraudSettings } from "../application/fraud-settings";

/**
 * CFG-7: edición del singleton `fraud_settings` desde Admin. La validación de
 * negocio y la escritura son de Antifraude (vía el puerto); acá solo se orquesta
 * authz → rate limit → audit.
 */
export async function updateFraudSettingsAction(raw: unknown) {
  return updateFraudSettings(adminDeps(), fraudSettingsAdapter, raw);
}
