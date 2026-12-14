"use server";

import { revalidatePath } from "next/cache";
import {
  publishTemplate,
  readTemplateVersion,
  resetTemplate,
  restoreTemplateVersion,
  sendTestEmail,
} from "../application/email-templates";
import { adminDeps } from "../data/admin-runtime";
import type { ActionResult } from "../data/admin-mutation";
import type { EmailTemplateVersionRecord } from "../../../lib/email/template-store";
import type { EmailEventId } from "../../../lib/email/types";

/**
 * Server Actions del Admin para plantillas de correo (U-22).
 *
 * Sin lógica propia: delegan en los casos de uso (authz por `requireAdmin`,
 * rate limit, TX + audit) y solo invalidan la ruta cuando el resultado es éxito.
 * El cliente no decide rol, evento ni versión: todo viaja y se valida server-side.
 */

const TEMPLATES_PATH = "/admin/plantillas-email";
const CONFIG_PATH = "/admin/configuracion";

function revalidateTemplates(): void {
  revalidatePath(TEMPLATES_PATH);
  revalidatePath(CONFIG_PATH);
}

export async function publishTemplateAction(
  input: unknown,
): Promise<ActionResult<{ eventId: EmailEventId; version: number; source: "custom" }>> {
  const result = await publishTemplate(adminDeps(), input);
  if (result.ok) revalidateTemplates();
  return result;
}

export async function resetTemplateAction(
  input: unknown,
): Promise<ActionResult<{ eventId: EmailEventId; version: number; source: "default" }>> {
  const result = await resetTemplate(adminDeps(), input);
  if (result.ok) revalidateTemplates();
  return result;
}

export async function readVersionAction(
  input: unknown,
): Promise<ActionResult<EmailTemplateVersionRecord>> {
  return readTemplateVersion(adminDeps(), input);
}

/**
 * Restaura una versión del historial como publicación nueva (AC-EM-08): el
 * snapshot lo lee el servidor, la versión vigente la manda el cliente y el
 * conflicto se resuelve igual que en `publish` (`TEMPLATE_CONFLICT`, 409).
 */
export async function restoreTemplateVersionAction(
  input: unknown,
): Promise<
  ActionResult<{
    eventId: EmailEventId;
    version: number;
    source: "custom";
    restoredFromVersion: number;
  }>
> {
  const result = await restoreTemplateVersion(adminDeps(), input);
  if (result.ok) revalidateTemplates();
  return result;
}

/** Prueba al propio admin; no invalida rutas porque no persiste cambios. */
export async function sendTestEmailAction(
  input: unknown,
): Promise<ActionResult<{ eventId: EmailEventId; result: "sent" }>> {
  return sendTestEmail(adminDeps(), input);
}
